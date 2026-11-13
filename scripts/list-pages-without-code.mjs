// cms F11 (LP-52): lists the Page documents that have no `code` on some version (draft or published, any locale), per site; exits 1 while there are any.
// Gate for F12 (code required). Run from the cms repo root with the usual DATABASE_* env: node [--env-file=.env] scripts/list-pages-without-code.mjs [--allow-remote]
import { groupDocuments, readRows, withStrapi } from './backfill-page-codes.mjs';
import { hasCode } from './import/page-codes.mjs';

/** Documents with at least one draft/published row without a code. */
export const withoutCode = (docs) => docs.filter((d) => [...d.drafts, ...d.pubs].some((r) => !hasCode(r.code)));

async function main() {
  const missing = await withStrapi(async (app) => withoutCode(groupDocuments(await readRows(app, 'draft'), await readRows(app, 'published'))));
  for (const d of missing) {
    console.log(`${d.site}\t${d.documentId}\tlegacy_motmaina_id=${d.legacy_motmaina_id ?? '-'}\tlegacy_dr_tariq_id=${d.legacy_dr_tariq_id ?? '-'}\t${d.title}`);
  }
  console.log(`pages without code: ${missing.length}`);
  process.exit(missing.length ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main().catch((e) => { console.error(e); process.exit(1); });
