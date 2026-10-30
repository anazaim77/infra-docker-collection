// Import runner (cms M4.2): legacy MySQL -> Strapi Document Service. Run from the cms repo root.
// Usage: node --env-file=.env scripts/import/run.mjs [--only site,blog-category] [--site motmaina|dr_tariq] [--check-html] [--limit N]
// Target Strapi DB = DATABASE_* env (override them for local runs, see README). Source = LEGACY_*_DATABASE_URL, read-only.
import { createRequire } from 'node:module';
import all from './importers/index.mjs';
import htmlCheck from './importers/html-check.mjs';
import { SITES, makeLegacy, makeReport } from './lib.mjs';

// CJS entry on purpose: the ESM build of @strapi/strapi fails to load its lodash import under plain node
const { createStrapi, compileStrapi } = createRequire(import.meta.url)('@strapi/strapi');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
// --check-html: dry run of the HTML transform over legacy rich text (uploads images, creates no documents)
const importers = process.argv.includes('--check-html') ? [htmlCheck] : all;
const only = arg('only')?.split(',');
const onlySite = arg('site');
if (onlySite && !SITES[onlySite]) throw new Error(`--site must be one of ${Object.keys(SITES).join(', ')}`);
// --limit N (or LIMIT=N): mini migration, first N rows of each main-content table (cms M4.9); lookups stay complete
const limitArg = arg('limit') ?? process.env.LIMIT;
const limit = limitArg ? Number(limitArg) : undefined;
if (limitArg && !(Number.isInteger(limit) && limit > 0)) throw new Error(`--limit must be a positive integer, got "${limitArg}"`);
const unknown = (only ?? []).filter((n) => !importers.some((i) => i.name === n));
if (unknown.length) throw new Error(`unknown importer(s): ${unknown.join(', ')}. Available: ${importers.map((i) => i.name).join(', ')}`);

// guard: the runner must never hit a managed/remote dev DB by accident (TiDB in .env needs TLS)
if (/^(1|true)$/i.test(process.env.DATABASE_SSL ?? '') && !process.argv.includes('--allow-remote')) {
  throw new Error('DATABASE_SSL is on (remote DB?). Override DATABASE_* for the target, or pass --allow-remote.');
}
console.log(`target: ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`);

// the audit-logs plugin would log every imported document (cms M2.7); config/plugins.ts reads this flag
process.env.AUDIT_LOGS_ENABLED = 'false';
const app = await createStrapi(await compileStrapi()).load();
const legacy = makeLegacy();
const report = makeReport();
let failed = false;
try {
  // site rows (ar + en, so `en` content rows can link them) are created on Strapi boot (src/index.ts ensureSites, cms M3.15)
  const siteDocs = app.documents('api::site.site');
  const ctxSites = {};
  for (const s of Object.values(SITES)) {
    const ar = await siteDocs.findFirst({ locale: 'ar', filters: { code: s.code } });
    if (!ar) throw new Error(`site ${s.code} missing (created on Strapi boot)`);
    if (!(await siteDocs.findFirst({ locale: 'en', filters: { documentId: ar.documentId } }))) throw new Error(`site ${s.code} has no en row (created on Strapi boot)`);
    ctxSites[s.code] = { ...s, documentId: ar.documentId };
  }
  for (const imp of importers) {
    if (only && !only.includes(imp.name)) continue;
    for (const code of imp.sites ?? Object.keys(SITES)) {
      if (onlySite && onlySite !== code) continue;
      console.log(`== ${imp.name} [${code}]`);
      await imp.run({ strapi: app, legacy, report, site: ctxSites[code], limit });
    }
  }
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  console.log(`\nREPORT${limit ? ` limit=${limit}` : ''}`);
  console.table(report.rows);
  console.log(JSON.stringify(report.rows));
  if (report.media) console.log('MEDIA PER COLUMN', JSON.stringify(report.media));
  if (report.missing.length) console.log('MISSING FILES', JSON.stringify(report.missing.slice(0, 50)), report.missing.length > 50 ? `... ${report.missing.length} total` : '');
  if (report.lossy.length) console.log('LOSSY / SKIPPED VALUES', report.lossy.length, JSON.stringify(report.lossy));
  if (Object.keys(report.tags).length) console.log('UNKNOWN TAGS', JSON.stringify(report.tags));
  await legacy.close();
  await app.destroy();
}
process.exit(failed ? 1 : 0);
