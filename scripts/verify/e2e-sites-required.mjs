// cms F14 follow-up 4 (LP-54) e2e: `sites` is `required: true`. Boots Strapi in-process against a THROWAWAY MySQL (database `f9v_sitesreq_*`, dropped at the end) and checks,
// through the Document Service, what the required flag does together with the "Choose at least one site" middleware (src/utils/site-sync.ts) and the importer write shapes.
// Run: npm run e2e:sites-required (needs docker; root password read from the container cms-import-mysql-1 env, never printed). Override: ALLOW_THROWAWAY_DB=1 F9_DB_PASSWORD=... [F9_DB_HOST F9_DB_PORT]. No .env is read.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { restoreSiteLinks } from '../../src/utils/site-links.ts';
import { SITE_TYPES } from '../../src/utils/site-sync.ts';
import { guard, createDb, dropDb, dbName, recorder } from './throwaway-db.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const phase = process.argv.some((a) => a === '--phase=main');
const out = (ok, name, detail = '') => console.log(`@@${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const msgOf = async (p) => { try { await p; return null; } catch (e) { return `${e.name}: ${e.message}`; } };

async function main() {
  process.chdir(ROOT);
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const strapi = await createStrapi(await compileStrapi({ appDir: ROOT, ignoreDiagnostics: true })).load();
  try {
    const k = strapi.db.connection;
    const blogs = strapi.documents('api::blog.blog');
    const sitesDoc = strapi.documents('api::site.site');
    const mtm = (await sitesDoc.findFirst({ filters: { code: 'motmaina' }, locale: 'ar' })).documentId;
    const drt = (await sitesDoc.findFirst({ filters: { code: 'dr_tariq' }, locale: 'ar' })).documentId;
    let n = 0;
    const data = (extra = {}) => ({ title: 'T', slug: `sr-${randomBytes(3).toString('hex')}-${n++}`, ...extra });
    const linksOf = async (documentId, status = 'draft', locale = 'ar') => ((await blogs.findOne({ documentId, status, locale, populate: ['sites'] }))?.sites ?? []).map((s) => s.code).sort().join(',');
    const ONE = 'ValidationError: Choose at least one site';

    out(strapi.contentType('api::blog.blog').attributes.sites.required === true, 'schema: blog.sites required = true');
    // middleware first: one clear message, never "sites must be defined."
    for (const [label, status] of [['draft', 'draft'], ['published', 'published']]) {
      const m = await msgOf(blogs.create({ locale: 'ar', status, data: data() }));
      out(m === ONE, `create without sites (${label}) -> exactly "Choose at least one site"`, String(m));
    }
    for (const v of [[], { set: [] }, { connect: [] }, null]) {
      const m = await msgOf(blogs.create({ locale: 'ar', data: data({ sites: v }) }));
      out(m === ONE, `create with sites=${JSON.stringify(v)} -> "Choose at least one site"`, String(m));
    }
    // allowed shapes
    const d1 = await blogs.create({ locale: 'ar', data: data({ sites: [mtm] }) });
    out((await linksOf(d1.documentId)) === 'motmaina', 'create draft with sites:[documentId] works (admin save once a site is picked)');
    const d2 = await blogs.create({ locale: 'ar', data: data({ sites: { connect: [mtm, drt] } }) });
    out((await linksOf(d2.documentId)) === 'dr_tariq,motmaina', 'create draft with sites:{connect:[..]} works');
    const d3 = await blogs.create({ locale: 'ar', status: 'published', data: data({ sites: [drt] }) });
    out((await linksOf(d3.documentId, 'published')) === 'dr_tariq', 'create directly published with a site works (required enforced on non-draft, satisfied)');
    // publish
    await blogs.publish({ documentId: d1.documentId });
    out((await linksOf(d1.documentId, 'published')) === 'motmaina', 'publish of a draft with a site works and the published row has the link');
    // updates
    await blogs.update({ documentId: d1.documentId, locale: 'ar', data: { title: 'T2' } });
    out(true, 'update without sites key keeps working');
    await blogs.update({ documentId: d2.documentId, locale: 'ar', data: { sites: { disconnect: [drt] } } });
    out((await linksOf(d2.documentId)) === 'motmaina', 'update disconnecting one of two sites works');
    for (const v of [[], { set: [] }, { disconnect: [mtm] }]) {
      const m = await msgOf(blogs.update({ documentId: d2.documentId, locale: 'ar', data: { sites: v } }));
      out(m === ONE, `update leaving no site (${JSON.stringify(v)}) -> "Choose at least one site"`, String(m));
    }
    // importer shapes: ar create with sites array, en row via update WITHOUT sites (lib.mjs upsert), then publish all locales
    const imp = await blogs.create({ locale: 'ar', status: 'draft', data: data({ sites: [mtm] }) });
    const en = await msgOf(blogs.update({ documentId: imp.documentId, locale: 'en', status: 'draft', data: { title: 'EN' } }));
    out(en === null, 'importer: en row created through update without sites works', String(en));
    out((await linksOf(imp.documentId, 'draft', 'en')) === 'motmaina', 'importer: the en draft row has the link too (non-localized relation copied)');
    const pub = await msgOf(blogs.publish({ documentId: imp.documentId, locale: '*' }));
    out(pub === null, 'importer: publish of ar + en works', String(pub));
    out((await linksOf(imp.documentId, 'published', 'en')) === 'motmaina', 'importer: published en row linked');
    // bypass: draft row without any link (legacy data), then publish -> what core says
    const legacy = await blogs.create({ locale: 'ar', data: data({ sites: [mtm] }) });
    const row = await k('blogs').where({ document_id: legacy.documentId }).first();
    await k('blogs_sites_lnk').where({ blog_id: row.id }).delete();
    const m = await msgOf(blogs.publish({ documentId: legacy.documentId }));
    out(m !== null, 'publish of a legacy draft WITHOUT any link (SQL bypass) is refused by core', String(m));
    const m2 = await msgOf(blogs.update({ documentId: legacy.documentId, locale: 'ar', data: { title: 'edit only' } }));
    out(m2 === null, 'saving such a legacy draft without touching sites still works (draft)', String(m2));
    const r = await restoreSiteLinks(strapi, SITE_TYPES); // what every boot does
    out(r.blogs.defaulted['motmaina (default motmaina)'] === 1 && (await linksOf(legacy.documentId)) === 'motmaina', 'boot backfill: the unlinked row gets the default site (motmaina), real Strapi tables', JSON.stringify(r.blogs));
    out((await msgOf(blogs.publish({ documentId: legacy.documentId }))) === null, 'and it can be published afterwards');
    // cleanup of all test rows through the Document Service
    for (const id of [d1, d2, d3, imp, legacy]) await blogs.delete({ documentId: id.documentId, locale: '*' });
    const left = (await k('blogs').count({ c: '*' }))[0].c; out(Number(left) === 0, 'cleanup: no blog rows left', String(left));
  } catch (e) {
    out(false, 'e2e ran without an exception', e.stack?.split('\n').slice(0, 4).join(' | '));
  }
  await strapi.destroy();
  process.exit(0);
}

if (phase) await main();
else {
  const c = guard();
  const t = recorder();
  const name = dbName('sitesreq');
  const secret = () => randomBytes(16).toString('hex');
  const env = {
    ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', STRAPI_TELEMETRY_DISABLED: 'true', STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
    DATABASE_HOST: c.host, DATABASE_PORT: String(c.port), DATABASE_NAME: name, DATABASE_USERNAME: c.user, DATABASE_PASSWORD: c.password,
    APP_KEYS: [secret(), secret(), secret(), secret()].join(','), API_TOKEN_SALT: secret(), ADMIN_JWT_SECRET: secret(), TRANSFER_TOKEN_SALT: secret(), ENCRYPTION_KEY: secret(), JWT_SECRET: secret(),
  };
  delete env.F9_DB_PASSWORD;
  await createDb(c, name);
  try {
    const r = await new Promise((resolve) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--phase=main'], { cwd: ROOT, env });
      let buf = '';
      p.stdout.on('data', (d) => (buf += d));
      p.stderr.on('data', (d) => (buf += d));
      p.on('close', (code) => resolve({ code, buf }));
    });
    const lines = r.buf.split('\n').filter((l) => l.startsWith('@@'));
    for (const l of lines) t.check(l.slice(2).replace(/^(PASS|FAIL)\s+/, ''), l.startsWith('@@PASS'));
    t.check('Strapi booted and the cases ran', r.code === 0 && lines.length > 0, r.code ? r.buf.slice(-800) : '');
  } finally {
    await dropDb(c, name);
  }
  process.exit(t.summary('e2e-sites-required') ? 1 : 0);
}
