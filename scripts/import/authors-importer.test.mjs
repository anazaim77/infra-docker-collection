import { test } from 'node:test';
import assert from 'node:assert/strict';
import posts from './importers/posts.mjs';
import library from './importers/library.mjs';
import { makeReport } from './lib.mjs';

// Fake Document Service: stores what the importer writes (draft rows), no Strapi, no DB.
function fakeStrapi() {
  const store = { authors: [], writes: [] };
  const docs = (uid) => ({
    findMany: async () => (uid === 'api::author.author' ? store.authors : []),
    findFirst: async () => null,
    create: async ({ data }) => {
      if (uid === 'api::author.author') { const a = { documentId: `author${store.authors.length + 1}`, ...data }; store.authors.push(a); return a; }
      store.writes.push({ uid, data }); return { documentId: `doc${store.writes.length}` };
    },
    update: async ({ data }) => { store.writes.push({ uid, data }); },
    publish: async () => {},
    unpublish: async () => {},
    delete: async () => {},
  });
  return { store, documents: docs, contentType: () => ({ attributes: {}, options: { draftAndPublish: true } }), db: { query: () => ({ count: async () => 0 }) } };
}
const site = { code: 'motmaina', legacyField: 'legacy_motmaina_id' };
const row = (id, author) => ({ News_ID: id, Title_ar: `t${id}`, Title_en: null, Content_ar: null, Content_en: null, Author: author, Tags: null, Category_ID: 1, Order_In_List: 0, Picture: null, Status: 1, TimeStamp: null, slug: `s${id}`, Schema: null });

test('blog importer: writes author_ref (find or create, once per name) and keeps the string; blank author = no relation', async () => {
  const strapi = fakeStrapi();
  const rows = [row(1, ' Dr Tariq '), row(2, 'Dr Tariq'), row(3, '   '), row(4, 'Other')];
  const legacy = { columns: async () => new Set(Object.keys(rows[0])), select: async () => rows };
  const blog = posts.find((i) => i.name === 'blog');
  await blog.run({ strapi, legacy, report: makeReport(), site });
  const blogs = strapi.store.writes.filter((w) => w.uid === 'api::blog.blog' && w.data.title);
  assert.deepEqual(blogs.map((w) => [w.data.author, w.data.author_ref ?? null]), [['Dr Tariq', 'author1'], ['Dr Tariq', 'author1'], [undefined, null], ['Other', 'author2']]);
  assert.deepEqual(strapi.store.authors.map((a) => a.name), ['Dr Tariq', 'Other']);
});

test('library importers: consultation-library and video-program write author_ref too', async () => {
  const strapi = fakeStrapi();
  const lib = { ID: 7, Title_ar: 'x', Title_en: null, Content_ar: null, Content_en: null, Author: 'Dr Lib', Category_ID: 1, Order_In_List: 0, Picture: null, Status: 1, TimeStamp: null };
  const legacy = { columns: async () => new Set(), select: async () => [lib] };
  for (const [name, code, uid] of [['consultation-library', 'motmaina', 'api::consultation-library.consultation-library'], ['video-program', 'dr_tariq', 'api::video-program.video-program']]) {
    const imp = library.find((i) => i.name === name);
    await imp.run({ strapi, legacy, report: makeReport(), site: { code, legacyField: `legacy_${code}_id` } });
    const w = strapi.store.writes.find((x) => x.uid === uid && x.data.title);
    assert.deepEqual([w.data.author, w.data.author_ref], ['Dr Lib', 'author1'], name);
  }
  assert.equal(strapi.store.authors.length, 1);
});
