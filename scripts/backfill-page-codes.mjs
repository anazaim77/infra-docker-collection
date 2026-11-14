// cms F11 (LP-52 stage 1): gives every Page document without a `code` its default (motmaina: String(legacy_motmaina_id); dr_tariq: scripts/import/page-codes.dr_tariq.json).
// Dry run by default; `--apply` writes. Idempotent: a second run changes nothing. Never overwrites a non-empty code.
// Run from the cms repo root with the usual DATABASE_* env: node [--env-file=.env] scripts/backfill-page-codes.mjs [--apply] [--allow-remote]
// Writes only through strapi.documents(): update() sets `code` on the DRAFT row (Strapi syncs the non-localized field to the drafts of the other locales);
// the published version of a locale gets it by re-publishing that locale (never locale '*': that would also publish locales that were never published).
// A locale whose draft has unpublished edits (draft.updatedAt > published.updatedAt) is NOT re-published (it would publish the editor's pending edits):
// it is listed as `pending_manual`, and scripts/list-pages-without-code.mjs keeps failing until an editor publishes it.
import { createRequire } from 'node:module';
import { DRT_CODES, defaultCode, hasCode } from './import/page-codes.mjs';

export const UID = 'api::page.page';
const FIELDS = ['documentId', 'locale', 'code', 'legacy_motmaina_id', 'legacy_dr_tariq_id', 'title', 'updatedAt'];

/** Every row (all locales) of a status, paged by 500 (limit -1 is not accepted by the Document Service). */
export async function readRows(strapi, status) {
  const out = [];
  for (let start = 0; ; start += 500) {
    const page = await strapi.documents(UID).findMany({ locale: '*', status, fields: FIELDS, populate: { sites: { fields: ['code'] } }, start, limit: 500, sort: ['documentId', 'locale'] });
    out.push(...page);
    if (page.length < 500) return out;
  }
}

/** Groups draft + published rows into one object per document. */
export function groupDocuments(drafts, pubs) {
  const docs = new Map();
  const doc = (r) => docs.get(r.documentId) ?? docs.set(r.documentId, { documentId: r.documentId, drafts: [], pubs: [] }).get(r.documentId);
  for (const r of drafts) doc(r).drafts.push(r);
  for (const r of pubs) doc(r).pubs.push(r);
  for (const d of docs.values()) {
    const rows = [...d.drafts, ...d.pubs];
    const first = (k) => rows.find((r) => r[k] != null)?.[k] ?? null;
    d.site = rows.flatMap((r) => (r.sites ?? []).map((x) => x.code))[0] ?? null; // cms F14: the code of the (first) site relation
    d.legacy_motmaina_id = first('legacy_motmaina_id');
    d.legacy_dr_tariq_id = first('legacy_dr_tariq_id');
    d.title = (d.drafts.find((r) => r.locale === 'ar') ?? rows[0])?.title ?? '';
    d.codes = [...new Set(rows.filter((r) => hasCode(r.code)).map((r) => String(r.code).trim()))];
  }
  return [...docs.values()];
}

const legacyIdOf = (d) => (d.site === 'dr_tariq' ? d.legacy_dr_tariq_id : d.legacy_motmaina_id);

/**
 * Plans the whole backfill (pure). Returns { plan: [{ d, code, draftLocales, publishLocales, pendingLocales }], report }.
 * report per site: { documents, already, to_update, skipped: [{documentId, reason}], pending_manual: [documentId|locale] }.
 */
export function planBackfill(docs, map = DRT_CODES) {
  const taken = new Map(); // code -> documentId, over existing codes
  for (const d of docs) for (const c of d.codes) taken.set(c, d.documentId);
  const report = {};
  const rep = (site) => (report[site ?? 'unknown'] ??= { documents: 0, already: 0, to_update: 0, skipped: [], pending_manual: [] });
  const plan = [];
  for (const d of docs) {
    const r = rep(d.site);
    r.documents++;
    let code;
    if (d.codes.length > 1) { r.skipped.push({ documentId: d.documentId, reason: `conflicting codes ${d.codes.join(' | ')}` }); continue; }
    if (d.codes.length === 1) code = d.codes[0];
    else {
      code = defaultCode(d.site, legacyIdOf(d), map);
      if (!code) { r.skipped.push({ documentId: d.documentId, reason: `no usable legacy id / map entry (site ${d.site}, legacy id ${legacyIdOf(d)})` }); continue; }
      if (taken.has(code)) { r.skipped.push({ documentId: d.documentId, reason: `code "${code}" already used by ${taken.get(code)}` }); continue; }
      taken.set(code, d.documentId);
    }
    const has = (x) => String(x.code ?? '').trim() === code;
    const draftLocales = d.drafts.filter((x) => !has(x)).map((x) => x.locale);
    const pubRows = d.pubs.filter((x) => !has(x));
    const pendingLocales = pubRows.filter((p) => { const dr = d.drafts.find((x) => x.locale === p.locale); return dr && new Date(dr.updatedAt) > new Date(p.updatedAt); }).map((p) => p.locale);
    const publishLocales = pubRows.map((p) => p.locale).filter((l) => !pendingLocales.includes(l));
    if (!draftLocales.length && !pubRows.length) { r.already++; continue; }
    r.to_update++;
    for (const l of pendingLocales) r.pending_manual.push(`${d.documentId}|${l}`);
    plan.push({ d, code, draftLocales, publishLocales, pendingLocales });
  }
  return { plan, report };
}

/** Executes the plan through the Document Service; returns the failures. */
export async function applyPlan(strapi, plan) {
  const docs = strapi.documents(UID);
  const failed = [];
  for (const { d, code, draftLocales, publishLocales } of plan) {
    try {
      for (const locale of draftLocales) await docs.update({ documentId: d.documentId, locale, data: { code } });
      for (const locale of publishLocales) await docs.publish({ documentId: d.documentId, locale });
    } catch (e) {
      failed.push(`${d.documentId}: ${e.message}`);
    }
  }
  return failed;
}

/** Boots Strapi (no HTTP server) and runs fn(app); refuses a remote DB unless --allow-remote. */
export async function withStrapi(fn) {
  if (/^(1|true)$/i.test(process.env.DATABASE_SSL ?? '') && !process.argv.includes('--allow-remote')) {
    throw new Error('DATABASE_SSL is on (remote DB?). Override DATABASE_* for the target, or pass --allow-remote.');
  }
  console.log(`target: ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`);
  process.env.AUDIT_LOGS_ENABLED = 'false';
  const { createStrapi, compileStrapi } = createRequire(import.meta.url)('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  try { return await fn(app); } finally { await app.destroy(); }
}

async function main() {
  const apply = process.argv.includes('--apply');
  let bad = false;
  await withStrapi(async (app) => {
    console.log(`mode: ${apply ? 'APPLY' : 'dry run'}`);
    const { plan, report } = planBackfill(groupDocuments(await readRows(app, 'draft'), await readRows(app, 'published')));
    for (const [site, r] of Object.entries(report)) {
      console.log(`${site}: documents=${r.documents} already_had_code=${r.already} ${apply ? 'updated' : 'would_update'}=${r.to_update} skipped=${r.skipped.length} pending_manual=${r.pending_manual.length}`);
      for (const s of r.skipped) console.log(`  skipped ${s.documentId}: ${s.reason}`);
      for (const x of r.pending_manual) console.log(`  pending_manual (draft has unpublished edits, publish it in the admin): ${x}`);
    }
    if (!apply) for (const p of plan) console.log(`  would set code "${p.code}" on ${p.d.documentId} (${p.d.site}, legacy ${legacyIdOf(p.d)}) drafts=[${p.draftLocales}] republish=[${p.publishLocales}]`);
    else {
      const failed = await applyPlan(app, plan);
      for (const f of failed) console.log('  FAILED:', f);
      bad = failed.length > 0;
    }
    bad ||= Object.values(report).some((r) => r.skipped.length);
  });
  process.exit(bad ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main().catch((e) => { console.error(e); process.exit(1); });
