import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapType } from './map-sites.mjs';

const IDS = { motmaina: 'sM', dr_tariq: 'sD' };
// in-memory Document Service: update connects on the draft, publish copies draft -> published
function fake(rows) {
  let clock = 100;
  const log = [];
  const api = () => ({
    findMany: async ({ status, start = 0, limit = 100 }) => rows.filter((r) => r.status === status).slice(start, start + limit),
    update: async ({ documentId, locale, data, status = 'draft' }) => {
      const r = rows.find((x) => x.documentId === documentId && x.locale === locale && x.status === status);
      for (const id of data.sites.connect) if (!r.sites.some((s) => s.documentId === id)) r.sites.push({ documentId: id });
      if (r.sites.length > 1) r.site = null; // the site-sync middleware
      r.updatedAt = new Date(++clock).toISOString(); log.push('update');
    },
    publish: async ({ documentId, locale }) => {
      const d = rows.find((x) => x.documentId === documentId && x.locale === locale && x.status === 'draft');
      const p = rows.find((x) => x.documentId === documentId && x.locale === locale && x.status === 'published');
      Object.assign(p, { sites: [...d.sites], site: d.site, updatedAt: d.updatedAt }); log.push('publish');
    },
  });
  return { documents: api, contentType: () => ({ options: { draftAndPublish: true } }), log };
}
const row = (documentId, locale, status, site, at, sites = []) => ({ documentId, locale, status, site, updatedAt: new Date(at).toISOString(), sites: sites.map((documentId) => ({ documentId })) });

test('mapType maps the legacy values (both -> two links, site NULL), drafts and published, both locales; never removes; second run is a no-op', async () => {
  const rows = [
    row('a', 'ar', 'draft', 'motmaina', 10), row('a', 'ar', 'published', 'motmaina', 10),
    row('a', 'en', 'draft', 'motmaina', 10), row('a', 'en', 'published', 'motmaina', 10),
    row('b', 'ar', 'draft', 'dr_tariq', 10), // draft only
    row('c', 'ar', 'draft', 'both', 10), row('c', 'ar', 'published', 'both', 10),
    row('d', 'ar', 'draft', 'motmaina', 50), row('d', 'ar', 'published', 'motmaina', 10), // pending edits
    row('e', 'ar', 'draft', null, 10), // no site
    row('g', 'ar', 'draft', 'both', 10, ['sM', 'sD']), row('g', 'ar', 'published', 'both', 10, ['sM', 'sD']), // already linked, only `site` to clear
    row('h', 'ar', 'draft', 'both', 50, ['sM', 'sD']), row('h', 'ar', 'published', 'both', 10, ['sM', 'sD']), // pending edits: published still cleared
    row('f', 'ar', 'draft', 'motmaina', 10, ['sD']), row('f', 'ar', 'published', 'motmaina', 10, ['sD']), // keeps its dr_tariq link
  ];
  const s = fake(rows);
  const dry = await mapType(s, 'x', IDS, { apply: false });
  assert.equal(s.log.length, 0);
  assert.deepEqual([dry.rows, dry.no_site, dry.draft_to_map, dry.published_to_map, dry.pending_manual.length], [9, 1, 6, 4, 1]);
  const a = await mapType(s, 'x', IDS, { apply: true });
  assert.deepEqual([a.draft_to_map, a.published_to_map, a.failed.length], [6, 4, 0]);
  const codes = (id, st, loc = 'ar') => rows.find((r) => r.documentId === id && r.status === st && r.locale === loc).sites.map((x) => x.documentId).sort();
  assert.deepEqual(codes('a', 'published', 'en'), ['sM']);
  assert.deepEqual(codes('b', 'draft'), ['sD']);
  assert.deepEqual(codes('c', 'published'), ['sD', 'sM']);
  assert.deepEqual(codes('d', 'draft'), ['sM']);
  assert.deepEqual(codes('d', 'published'), []); // pending: not published
  assert.deepEqual(codes('f', 'published'), ['sD', 'sM']);
  const site = (id, st) => rows.find((r) => r.documentId === id && r.status === st).site;
  for (const id of ['c', 'g', 'h']) for (const st of ['draft', 'published']) assert.equal(site(id, st), null, `${id} ${st}`);
  assert.deepEqual(codes('g', 'draft'), ['sD', 'sM']); // links untouched
  assert.equal(site('a', 'draft'), 'motmaina'); // single sites keep their code
  const n = s.log.length;
  const again = await mapType(s, 'x', IDS, { apply: true });
  assert.equal(s.log.length, n); // nothing written
  assert.deepEqual([again.draft_to_map, again.published_to_map, again.pending_manual.length], [0, 0, 1]); // the pending document is only reported
});
