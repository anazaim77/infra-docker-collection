// rewriteHtml with a fake strapi (no DB, no bucket). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeReport } from './lib.mjs';
import { rewriteHtml } from './html.mjs';

const PNG = Buffer.from('iVBORw0KGgo=', 'base64');
function fake() {
  const files = [];
  const strapi = {
    db: { query: (uid) => ({
      findMany: async () => [{ id: 7, path: '/7' }],
      findOne: async ({ where }) => files.find((f) => f.name.startsWith(where.name.$startsWith) && f.folderPath === where.folderPath),
    }) },
    plugin: () => ({ service: () => ({ upload: async ({ data, files: f }) => {
      const file = { name: data.fileInfo.name, url: `https://cdn/cms/blog/${data.fileInfo.name}`, folderPath: '/7' };
      files.push(file);
      return [file];
    } }) }),
  };
  const ctx = { strapi, report: makeReport(), site: { code: 'motmaina' }, fetchFile: async () => null };
  return { ctx, files };
}
const b64 = (b) => `data:image/png;base64,${b.toString('base64')}`;

test('base64 -> url, dedupe, attributes kept', async () => {
  const { ctx, files } = fake();
  const html = `<figure class="image"><img style="width:5px" alt="a>b" src="${b64(PNG)}" width="10"></figure><p>x</p><img src='${b64(PNG)}'>`;
  const out = await rewriteHtml(ctx, html, { table: 'news', folder: 'blog', legacyId: 1 });
  const url = files[0].url;
  assert.equal(out, `<figure class="image"><img style="width:5px" alt="a>b" src="${url}" width="10"></figure><p>x</p><img src='${url}'>`);
  assert.equal(files.length, 1);
  assert.match(files[0].name, /^[0-9a-f]{64}\.png$/);
  const r = ctx.report.row('motmaina', 'news');
  assert.deepEqual([r.rewritten_images, r.uploaded_files], [2, 1]);
  // "re-run": fresh memo (new strapi object), same DB -> found by name, nothing uploaded
  const again = { ...ctx, strapi: { ...ctx.strapi }, report: makeReport() };
  const out2 = await rewriteHtml(again, html, { table: 'news', folder: 'blog', legacyId: 1 });
  assert.equal(out2, out);
  assert.equal(files.length, 1);
  assert.equal(again.report.row('motmaina', 'news').uploaded_files, 0);
});

test('relative / legacy host missing is kept and counted; external untouched; unknown tags', async () => {
  const { ctx } = fake();
  const html = '<img src="content/a.jpg"><img src="https://motmaina.com/x.png"><img src="https://lh7-us.googleusercontent.com/z"><script>1</script><p>ok</p>';
  const out = await rewriteHtml({ ...ctx, fetchFile: undefined }, html, { table: 'custome_pages', folder: 'pages', legacyId: 9 });
  assert.equal(out, html);
  const r = ctx.report.row('motmaina', 'custome_pages');
  assert.equal(r.missing_files, 2);
  assert.deepEqual(ctx.report.missing.map((m) => [m.legacy_id, m.src]), [[9, 'content/a.jpg'], [9, 'https://motmaina.com/x.png']]);
  assert.equal(r.unknown_html_tags, 1);
  assert.deepEqual(ctx.report.tags['motmaina.custome_pages'], { script: 1 });
});

test('unknown-tag scan counts real tags only (not attribute text, script/style bodies, comments)', async () => {
  const { ctx } = fake();
  const html = '<p title="<fabricated>">ok</p><script>const s = "<fabricated>";</script><style>a::after{content:"<fabricated>"}</style><!-- <fabricated> --><oembed url="x"></oembed><Widget>';
  await rewriteHtml(ctx, html, { table: 'news', folder: 'blog', legacyId: 1 });
  assert.equal(ctx.report.row('motmaina', 'news').unknown_html_tags, 4);
  assert.deepEqual(ctx.report.tags['motmaina.news'], { script: 1, style: 1, oembed: 1, widget: 1 });
});

test('fetched legacy file is uploaded and src rewritten', async () => {
  const { ctx, files } = fake();
  const out = await rewriteHtml({ ...ctx, fetchFile: async () => ({ buffer: PNG, mime: 'image/png' }) }, '<img src="content/a.png">', { table: 'news', folder: 'blog', legacyId: 2 });
  assert.equal(out, `<img src="${files[0].url}">`);
});

test('truncated base64 img at the end is dropped and counted', async () => {
  const { ctx } = fake();
  const out = await rewriteHtml(ctx, '<p>a</p><img style="x" src="data:image/jpeg;base64,/9j/4AAQ', { table: 'news', folder: 'blog', legacyId: 38 });
  assert.equal(out, '<p>a</p>');
  assert.equal(ctx.report.row('motmaina', 'news').missing_files, 1);
});

test('unquoted src is rewritten (base64 and legacy file)', async () => {
  const { ctx, files } = fake();
  const out = await rewriteHtml({ ...ctx, fetchFile: async () => ({ buffer: PNG, mime: 'image/png' }) }, `<img class=a src=${b64(PNG)} width=5><img src=content/a.png>`, { table: 'news', folder: 'blog', legacyId: 3 });
  assert.equal(out, `<img class=a src=${files[0].url} width=5><img src=${files[0].url}>`);
  assert.equal(ctx.report.row('motmaina', 'news').rewritten_images, 2);
});

test('<img> inside HTML comments is ignored, bytes preserved', async () => {
  const { ctx, files } = fake();
  const html = `<p>a</p><!-- <img src="content/a.jpg"> <img src="${b64(PNG)}"> --><img src="${b64(PNG)}"><!-- <img src="${b64(PNG)}">`;
  const out = await rewriteHtml(ctx, html, { table: 'news', folder: 'blog', legacyId: 4 });
  assert.equal(out, `<p>a</p><!-- <img src="content/a.jpg"> <img src="${b64(PNG)}"> --><img src="${files[0].url}"><!-- <img src="${b64(PNG)}">`);
  const r = ctx.report.row('motmaina', 'news');
  assert.deepEqual([r.missing_files, r.rewritten_images], [0, 1]);
});

const rw = async (html, fetchFile = async () => null) => {
  const { ctx, files } = fake();
  const out = await rewriteHtml({ ...ctx, fetchFile }, html, { table: 'news', folder: 'blog', legacyId: 5 });
  return { out, files, r: ctx.report.row('motmaina', 'news') };
};

test('<img> text inside <script> and inside another tag attribute is ignored', async () => {
  const html = `<script>const x = '<img src="content/a.jpg">';</script><p title='<img src="content/a.jpg">'>ok</p><p title="<img src=${b64(PNG)}>">x</p>`;
  const { out, files, r } = await rw(html, async () => { throw new Error('must not fetch'); });
  assert.equal(out, html);
  assert.equal(files.length, 0);
  assert.equal(r.missing_files + r.rewritten_images, 0);
});

test('truncated tail only counts for a real <img> outside comment and script', async () => {
  for (const html of ['<p>keep</p><!-- <img src="data:image/png;base64,aGVsbG8="', '<script>x="<img src=\'data:image/png;base64,aGVsbG8=" </script', '<p>k</p><!-- <img src="data:image/png;base64,aGVsbG8="-->']) {
    const { out, r } = await rw(html);
    assert.equal(out, html);
    assert.equal(r.missing_files, 0);
  }
  for (const tail of ['<img src="data:image/png;base64,aGVs', "<img src='data:image/png;base64,aGVs", '<img src=data:image/png;base64,aGVs', '<img class="a" src="data:image/png;base64,aGVs" wid']) {
    const { out, r } = await rw(`<p>keep</p>${tail}`);
    assert.equal(out, '<p>keep</p>');
    assert.equal(r.missing_files, 1);
  }
});
