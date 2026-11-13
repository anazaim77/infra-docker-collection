import test from 'node:test';
import assert from 'node:assert/strict';
import { makeReport } from './lib.mjs';
import banner from './importers/banner.mjs';

// cms F6: banner.image is required, so a slide without a usable image is skipped and reported, never imported without one
test('banner importer skips slides without an image and does not crash', async () => {
  const writes = [];
  const ctx = {
    site: { code: 'dr_tariq', legacyField: 'legacy_dr_tariq_id' },
    report: makeReport(),
    fetchFile: async () => null,
    legacy: {
      columns: async () => new Set(),
      select: async () => [
        { Slide_ID: 1, Title_ar: 'a', Slide_Image: null, Status: 1 },
        { Slide_ID: 2, Title_ar: 'b', Slide_Image: 'gone.jpg', Status: 1 },
      ],
    },
    strapi: { documents: () => ({ findFirst: async () => (writes.push('x'), null), create: async () => (writes.push('x'), {}) }), contentType: () => ({}) },
  };
  await banner.run(ctx);
  assert.equal(writes.length, 0);
  const r = ctx.report.row('dr_tariq', 'website_slider');
  assert.equal(r.skipped, 2);
  assert.equal(r.source_rows, 2);
  assert.deepEqual(ctx.report.lossy.map((l) => [l.legacy_id, l.field]), [[1, 'Slide_Image'], [2, 'Slide_Image']]);
});
