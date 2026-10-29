// attachMedia with a fake strapi + injected fetcher (cms M4.5). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeReport } from './lib.mjs';
import { LEGACY_DIR, attachMedia } from './media.mjs';

const PNG = Buffer.from('iVBORw0KGgo=', 'base64');
function fake(available) {
  const files = [];
  const asked = [];
  const strapi = {
    db: { query: () => ({
      findMany: async () => [{ id: 7, path: '/7' }],
      findOne: async ({ where }) => files.find((f) => f.name.startsWith(where.name.$startsWith) && f.folderPath === where.folderPath),
    }) },
    plugin: () => ({ service: () => ({ upload: async ({ data }) => {
      const file = { id: 100 + files.length, name: data.fileInfo.name, url: `https://cdn/cms/books/${data.fileInfo.name}`, folderPath: '/7' };
      files.push(file);
      return [file];
    } }) }),
  };
  const fetchFile = async (site, src) => { asked.push(src); return available.has(src) ? { buffer: PNG, mime: 'application/octet-stream' } : null; };
  return { ctx: { strapi, report: makeReport(), site: { code: 'dr_tariq' }, fetchFile }, files, asked };
}

test('every mapped column has a legacy dir under content/ (or an explicit null)', () => {
  for (const [k, dir] of Object.entries(LEGACY_DIR)) assert.ok(dir === null || /^content\/[\w-]+\/$/.test(dir), k);
});

test('fallback column, url from mapped dir, dedupe and re-run upload nothing', async () => {
  const { ctx, files, asked } = fake(new Set(['content/services/a%20b_thumb.png']));
  const row = { Original_Img: 'x.png', Icon: 'a b_thumb.png' };
  const id = await attachMedia(ctx, { table: 'services', row, id: 5, columns: ['Original_Img', 'Icon'], folder: 'books' });
  assert.equal(id, 100);
  assert.deepEqual(asked, ['content/services/x.png', 'content/services/a%20b_thumb.png']);
  assert.match(files[0].name, /^[0-9a-f]{64}\.png$/); // mime fell back to the extension
  const again = { ...ctx, strapi: { ...ctx.strapi }, report: makeReport() };
  assert.equal(await attachMedia(again, { table: 'services', row, id: 5, columns: ['Original_Img', 'Icon'], folder: 'books' }), 100);
  assert.equal(files.length, 1);
  const r = ctx.report.row('dr_tariq', 'services');
  assert.deepEqual([r.attached_files, r.uploaded_files, r.missing_files], [1, 1, 0]);
  assert.equal(again.report.row('dr_tariq', 'services').uploaded_files, 0);
});

test('missing / unmapped / blank: undefined, reported only when a filename exists', async () => {
  const { ctx } = fake(new Set());
  const t = (table, row, columns) => attachMedia(ctx, { table, row, id: 1, columns, folder: 'pages' });
  assert.equal(await t('clients', { Picture: 'gone.png' }, ['Picture']), undefined);
  assert.equal(await t('aboutus', { Picture: 'd306.jpg' }, ['Picture']), undefined); // no known legacy folder
  assert.equal(await t('clients', { Picture: '  ' }, ['Picture']), undefined);
  assert.equal(ctx.report.row('dr_tariq', 'clients').missing_files, 1);
  assert.equal(ctx.report.row('dr_tariq', 'aboutus').missing_files, 1);
  assert.deepEqual(ctx.report.missing.map((m) => [m.table, m.legacy_id, m.column, m.filename]), [['clients', 1, 'Picture', 'gone.png'], ['aboutus', 1, 'Picture', 'd306.jpg']]);
});
