// cms F14 (LP-54): fills the many-to-many relation `sites` from the enumeration `site` on the 15 content types:
// motmaina -> [motmaina], dr_tariq -> [dr_tariq], a legacy `both` (no longer in the enumeration, kept in case an environment still has it) -> [motmaina, dr_tariq] and then `site` = NULL on draft AND published (the site-sync middleware derives it from the relation). Never removes a relation (connect only), all locales, draft AND published rows.
// Dry run by default; `--apply` writes. Idempotent: a second run changes nothing. Run from the cms repo root with the usual DATABASE_* env:
//   node [--env-file=.env] scripts/map-sites.mjs [--apply] [--allow-remote]
// Writes only through strapi.documents(): update() connects on the DRAFT row of each locale; the published version is a copy of the draft, so it is
// linked by publish() of that locale, but only when the draft has no unpublished changes (draft.updatedAt <= published.updatedAt), otherwise
// publishing would also publish the editor's pending edits: those are listed as `pending_manual` and left for an editor to publish.
import { createRequire } from 'node:module';

export const TYPES = [
  'api::achievement.achievement', 'api::album.album', 'api::banner.banner', 'api::blog-category.blog-category', 'api::blog.blog', 'api::book.book',
  'api::consultation-library-category.consultation-library-category', 'api::consultation-library.consultation-library', 'api::news-category.news-category',
  'api::news-item.news-item', 'api::page.page', 'api::publisher.publisher', 'api::video-category.video-category', 'api::video-episode.video-episode',
  'api::video-program.video-program',
];
const POPULATE = { sites: { fields: ['documentId'] } };
const rowKey = (r) => `${r.documentId}|${r.locale}`;
/** Site codes the enumeration value stands for. */
export const codesOf = (site) => (site === 'both' ? ['motmaina', 'dr_tariq'] : site === 'motmaina' || site === 'dr_tariq' ? [site] : []);

async function readAll(docs, status) {
  const out = [];
  for (let start = 0; ; start += 500) {
    const page = await docs.findMany({ locale: '*', status, fields: ['documentId', 'locale', 'site', 'updatedAt'], populate: POPULATE, start, limit: 500, sort: ['documentId', 'locale'] });
    out.push(...page);
    if (page.length < 500) return out;
  }
}

/** Maps one content type; `siteIds` = { motmaina: documentId, dr_tariq: documentId }. Returns the counters. */
export async function mapType(strapi, uid, siteIds, { apply }) {
  const docs = strapi.documents(uid);
  const hasDp = !!strapi.contentType(uid).options?.draftAndPublish;
  const byId = Object.fromEntries(Object.entries(siteIds).map(([code, id]) => [id, code]));
  const have = (r) => new Set((r?.sites ?? []).map((s) => byId[s.documentId]).filter(Boolean));
  const drafts = await readAll(docs, 'draft');
  const pubs = hasDp ? new Map((await readAll(docs, 'published')).map((r) => [rowKey(r), r])) : new Map();
  const c = { rows: drafts.length, no_site: 0, already_mapped: 0, draft_to_map: 0, published_to_map: 0, site_cleared: 0, pending_manual: [], failed: [] };
  for (const d of drafts) {
    const want = codesOf(d.site);
    if (!want.length) { c.no_site++; continue; }
    const pub = pubs.get(rowKey(d));
    const missing = want.filter((x) => !have(d).has(x));
    const pubOk = !pub || want.every((x) => have(pub).has(x));
    const multi = want.length > 1; // a legacy `both`: `site` becomes NULL once linked
    const clearD = multi && d.site != null;
    const clearP = multi && !!pub && pub.site != null;
    if (!missing.length && pubOk && !clearD && !clearP) { c.already_mapped++; continue; }
    const pending = !pubOk && new Date(d.updatedAt) > new Date(pub.updatedAt); // draft has unpublished edits
    if (missing.length) c.draft_to_map++;
    if (!pubOk && !pending) c.published_to_map++;
    if (pending) c.pending_manual.push(rowKey(d));
    if (clearD || clearP) c.site_cleared++;
    if (!apply) continue;
    try {
      const connect = { sites: { connect: (missing.length ? missing : want).map((x) => siteIds[x]) } }; // links are only ever added; the middleware sets `site`
      if (missing.length || clearD) await docs.update({ documentId: d.documentId, locale: d.locale, data: connect });
      if (!pubOk && !pending) await docs.publish({ documentId: d.documentId, locale: d.locale }); // the published copy takes the draft's `site`
      else if (clearP) await docs.update({ documentId: d.documentId, locale: d.locale, status: 'published', data: connect });
    } catch (e) {
      c.failed.push(`${rowKey(d)}: ${e.message}`);
    }
  }
  return c;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (/^(1|true)$/i.test(process.env.DATABASE_SSL ?? '') && !process.argv.includes('--allow-remote')) {
    throw new Error('DATABASE_SSL is on (remote DB?). Override DATABASE_* for the target, or pass --allow-remote.');
  }
  console.log(`target: ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}  mode: ${apply ? 'APPLY' : 'dry run'}`);
  process.env.AUDIT_LOGS_ENABLED = 'false';
  const { createStrapi, compileStrapi } = createRequire(import.meta.url)('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  let failed = false;
  try {
    const siteIds = {};
    for (const code of ['motmaina', 'dr_tariq']) {
      const s = await app.documents('api::site.site').findFirst({ locale: 'ar', filters: { code } });
      if (!s) throw new Error(`site ${code} missing (created on Strapi boot)`);
      siteIds[code] = s.documentId;
    }
    for (const uid of TYPES) {
      const { pending_manual, failed: f, ...n } = await mapType(app, uid, siteIds, { apply });
      console.log(uid, JSON.stringify(n), `pending_manual=${pending_manual.length}`, `failed=${f.length}`);
      for (const x of pending_manual.slice(0, 20)) console.log('  pending_manual (draft has unpublished changes, publish it in the admin):', x);
      for (const x of f.slice(0, 20)) console.log('  FAILED:', x);
      if (f.length) failed = true;
    }
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await app.destroy();
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
