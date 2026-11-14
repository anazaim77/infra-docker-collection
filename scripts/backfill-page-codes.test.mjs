import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlan, groupDocuments, planBackfill } from './backfill-page-codes.mjs';
import { withoutCode } from './list-pages-without-code.mjs';

const T = (n) => new Date(n).toISOString();
const row = (documentId, locale, site, legacy, code, updatedAt = 10) => ({ documentId, locale, sites: site ? [{ code: site }] : [], legacy_motmaina_id: site === 'motmaina' ? legacy : null, legacy_dr_tariq_id: site === 'dr_tariq' ? legacy : null, code, title: `t${documentId}`, updatedAt: T(updatedAt) });

// in-memory Document Service: update touches the draft (and syncs the other locale drafts), publish copies draft -> published for that locale
function fake(drafts, pubs) {
  const calls = [];
  const api = {
    update: async ({ documentId, locale, data }) => { calls.push(['update', documentId, locale]); drafts.filter((r) => r.documentId === documentId).forEach((r) => Object.assign(r, data, { updatedAt: T(500) })); },
    publish: async ({ documentId, locale }) => { calls.push(['publish', documentId, locale]); const d = drafts.find((r) => r.documentId === documentId && r.locale === locale); Object.assign(pubs.find((r) => r.documentId === documentId && r.locale === locale), { code: d.code, updatedAt: d.updatedAt }); },
  };
  return { documents: () => api, calls };
}
const seed = () => {
  const drafts = [
    row('m1', 'ar', 'motmaina', 5, null), row('m1', 'en', 'motmaina', 5, null),
    row('m2', 'ar', 'motmaina', 40, null), // draft only
    row('m3', 'ar', 'motmaina', 7, 'privacy-policy'), row('m4', 'ar', 'motmaina', 8, null, 50), // pending edit below
    row('m5', 'ar', 'motmaina', null, null), // no usable id
    row('d1', 'ar', 'dr_tariq', 2, null), row('d2', 'ar', 'dr_tariq', 99, null), row('d3', 'ar', 'dr_tariq', 3, 'about'),
    row('m6', 'ar', 'motmaina', 9, null), row('x1', 'ar', 'motmaina', 77, '9'), // m6 would get "9", already taken by x1
  ];
  const pubs = [
    row('m1', 'ar', 'motmaina', 5, null), row('m1', 'en', 'motmaina', 5, null),
    row('m3', 'ar', 'motmaina', 7, 'privacy-policy'), row('m4', 'ar', 'motmaina', 8, null, 10),
    row('d1', 'ar', 'dr_tariq', 2, null), row('d3', 'ar', 'dr_tariq', 3, 'about'), row('x1', 'ar', 'motmaina', 77, '9'),
  ];
  return { drafts, pubs };
};

test('plan: expected documents, skips, pending, taken codes; dry plan writes nothing', () => {
  const { drafts, pubs } = seed();
  const { plan, report } = planBackfill(groupDocuments(drafts, pubs));
  assert.deepEqual(plan.map((p) => [p.d.documentId, p.code]).sort(), [['d1', 'resume'], ['m1', '5'], ['m2', '40'], ['m4', '8']]);
  assert.equal(report.motmaina.already, 2); // m3, x1
  assert.deepEqual(report.motmaina.skipped.map((s) => s.documentId).sort(), ['m5', 'm6']);
  assert.deepEqual(report.dr_tariq.skipped.map((s) => s.documentId), ['d2']);
  assert.deepEqual(report.motmaina.pending_manual, ['m4|ar']);
  assert.equal(drafts.filter((r) => r.code).length, 3);
});

test('apply: every version gets the code, existing codes stay, draft-only gets it on the draft, pending stays unpublished, second run is a no-op', async () => {
  const { drafts, pubs } = seed();
  const s = fake(drafts, pubs);
  const run = async () => { const { plan, report } = planBackfill(groupDocuments(drafts, pubs)); const failed = await applyPlan(s, plan); return { plan, report, failed }; };
  const first = await run();
  assert.deepEqual(first.failed, []);
  const by = (a, id, l) => a.find((r) => r.documentId === id && r.locale === l).code;
  assert.equal(by(drafts, 'm1', 'ar'), '5'); assert.equal(by(drafts, 'm1', 'en'), '5');
  assert.equal(by(pubs, 'm1', 'ar'), '5'); assert.equal(by(pubs, 'm1', 'en'), '5');
  assert.equal(by(drafts, 'm2', 'ar'), '40'); assert.equal(pubs.some((r) => r.documentId === 'm2'), false);
  assert.equal(by(drafts, 'm3', 'ar'), 'privacy-policy'); assert.equal(by(drafts, 'd3', 'ar'), 'about');
  assert.equal(by(drafts, 'd1', 'ar'), 'resume'); assert.equal(by(pubs, 'd1', 'ar'), 'resume');
  assert.equal(by(drafts, 'm4', 'ar'), '8'); assert.equal(by(pubs, 'm4', 'ar'), null); // pending edits: not published
  assert.equal(s.calls.some((c) => c[0] === 'publish' && c[1] === 'm4'), false);
  assert.equal(by(drafts, 'm5', 'ar'), null);
  const codes = [...new Set(drafts.filter((r) => r.code).map((r) => `${r.documentId}=${r.code}`))].map((x) => x.split('=')[1]); assert.equal(new Set(codes).size, codes.length);
  const calls = s.calls.length;
  const second = await run();
  assert.equal(second.plan.filter((p) => p.d.documentId !== 'm4').length, 0); // only the pending one is still open
  assert.equal(s.calls.length, calls);
});

test('verification rule: a missing code on any version counts, all set does not', () => {
  const { drafts, pubs } = seed();
  assert.deepEqual(withoutCode(groupDocuments(drafts, pubs)).map((d) => d.documentId).sort(), ['d1', 'd2', 'm1', 'm2', 'm4', 'm5', 'm6']);
  assert.equal(withoutCode(groupDocuments([row('a', 'ar', 'motmaina', 1, '1')], [row('a', 'ar', 'motmaina', 1, '1')])).length, 0);
  assert.equal(withoutCode(groupDocuments([row('a', 'ar', 'motmaina', 1, '1')], [row('a', 'ar', 'motmaina', 1, null)])).length, 1);
});
