// cms F10 (LP-49): fills the Author relation (`author_ref`) from the legacy string `author` of blog, news-item, consultation-library, video-program.
// The string stays untouched (fallback in the API). Dry run by default; `--apply` writes. Idempotent: a second run changes nothing.
// Run from the cms repo root with the usual DATABASE_* env: node [--env-file=.env] scripts/map-authors.mjs [--apply] [--allow-remote]
// Writes only through strapi.documents(): update() sets the relation on the DRAFT row of each locale; a published version is a copy of the draft,
// so it is linked by publish() of that locale, but only when the draft has no unpublished changes (draft.updatedAt <= published.updatedAt),
// otherwise publishing would also publish the editor's pending edits: those documents are listed as `pending_manual` and left for an editor to publish.
import { createRequire } from 'node:module';
import { authorName, makeAuthorResolver } from './import/authors.mjs';

export const TYPES = ['api::blog.blog', 'api::news-item.news-item', 'api::consultation-library.consultation-library', 'api::video-program.video-program'];
const POPULATE = { author_ref: { fields: ['documentId'] } };
const rowKey = (r) => `${r.documentId}|${r.locale}`;

/** One page-safe read of every row of a status (limit -1 is not accepted by the Document Service, so page by 500). */
async function readAll(docs, status) {
  const out = [];
  for (let start = 0; ; start += 500) {
    const page = await docs.findMany({ locale: '*', status, fields: ['documentId', 'locale', 'author', 'updatedAt'], populate: POPULATE, start, limit: 500, sort: ['documentId', 'locale'] });
    out.push(...page);
    if (page.length < 500) return out;
  }
}

/** Maps one content type; returns the counters. `resolve` finds/creates Authors (dry: never creates). */
export async function mapType(strapi, uid, resolve, { apply }) {
  const docs = strapi.documents(uid);
  const hasDp = !!strapi.contentType(uid).options?.draftAndPublish;
  const drafts = await readAll(docs, 'draft');
  const pubs = hasDp ? new Map((await readAll(docs, 'published')).map((r) => [rowKey(r), r])) : new Map();
  const c = { rows: drafts.length, with_author: 0, empty_skipped: 0, already_linked: 0, draft_to_link: 0, published_to_link: 0, pending_manual: [], failed: [] };
  for (const d of drafts) {
    const name = authorName(d.author);
    if (!name) { c.empty_skipped++; continue; }
    c.with_author++;
    const target = await resolve(name);
    if (!target) { c.failed.push(`${d.documentId}|${d.locale}: name not usable`); continue; }
    const pub = pubs.get(rowKey(d));
    const draftOk = d.author_ref?.documentId === target;
    const pubOk = !pub || pub.author_ref?.documentId === target;
    if (draftOk && pubOk) { c.already_linked++; continue; }
    const pending = !pubOk && new Date(d.updatedAt) > new Date(pub.updatedAt); // draft has unpublished edits
    if (!draftOk) c.draft_to_link++;
    if (!pubOk && !pending) c.published_to_link++;
    if (pending) c.pending_manual.push(`${d.documentId}|${d.locale}`);
    if (!apply) continue;
    try {
      if (!draftOk) await docs.update({ documentId: d.documentId, locale: d.locale, data: { author_ref: target } });
      if (!pubOk && !pending) await docs.publish({ documentId: d.documentId, locale: d.locale });
    } catch (e) {
      c.failed.push(`${d.documentId}|${d.locale}: ${e.message}`);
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
    const resolve = await makeAuthorResolver(app, { dry: !apply });
    const report = {};
    for (const uid of TYPES) report[uid] = await mapType(app, uid, resolve, { apply });
    for (const [uid, c] of Object.entries(report)) {
      const { pending_manual, failed: f, ...n } = c;
      console.log(uid, JSON.stringify(n), `pending_manual=${pending_manual.length}`, `failed=${f.length}`);
      for (const x of pending_manual.slice(0, 20)) console.log('  pending_manual (draft has unpublished changes, publish it in the admin):', x);
      for (const x of f.slice(0, 20)) console.log('  FAILED:', x);
      if (f.length) failed = true;
    }
    console.log(`authors ${apply ? 'created' : 'to create'}: ${resolve.created}`);
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await app.destroy();
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
