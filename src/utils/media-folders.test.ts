// Bucket key prefix helpers (cms M2.6). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prefixFromUrl, registerMediaPrefixes, slug } from './media-folders.ts';

test('prefixFromUrl', () => {
  assert.equal(prefixFromUrl('https://b.host/cms/books/a_1.png', 'cms'), 'books');
  assert.equal(prefixFromUrl('https://cdn/c/cms/books/thumbnail_a_1.png', 'cms'), 'books');
  assert.equal(prefixFromUrl('https://host/bucket/cms/blog/a.png', 'cms'), 'blog');
  assert.equal(prefixFromUrl('https://b.host/cms/a_1.png', 'cms'), '');
  assert.equal(prefixFromUrl('/uploads/a.png', 'cms'), '');
  assert.equal(prefixFromUrl(undefined, 'cms'), '');
});

test('slug', () => {
  assert.equal(slug('Books'), 'books');
  assert.equal(slug(' Dr Tariq/../x '), 'dr-tariq-x');
  assert.equal(slug('كتب'), '');
});

// Fake strapi: folders 1=books, 2=blog; records what the wrapped upload service / provider receive.
function fake() {
  const folders = [{ id: 1, path: '/1', pathId: 1, name: 'Books' }, { id: 2, path: '/2', pathId: 2, name: 'blog' }];
  const calls: any[] = [];
  const deleted: any[] = [];
  const provider: any = { delete: async (f: any) => deleted.push(f) };
  const svc: any = {
    upload: async (a: any) => { calls.push(a); return a.files.map((f: any) => ({ name: f.name })); },
    replace: async () => ({}),
    findOne: async () => ({ url: 'https://h/cms/books/a.png' }),
  };
  const strapi: any = {
    config: { get: () => ({ provider: 'aws-s3', providerOptions: { rootPath: 'cms' } }) },
    plugin: () => ({ provider, service: () => svc }),
    db: { query: () => ({ findOne: async ({ where }: any) => folders.find((f) => (where.id ? f.id === where.id : f.pathId === where.pathId)) }) },
  };
  registerMediaPrefixes(strapi);
  return { svc, provider, calls, deleted };
}

test('upload resolves the prefix per file in a mixed batch', async () => {
  const { svc, calls } = fake();
  const res = await svc.upload({ data: { fileInfo: [{ folder: 1 }, { folder: 2 }, {}] }, files: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] });
  assert.deepEqual(res.map((r: any) => r.name), ['a', 'b', 'c']);
  assert.deepEqual(calls.map((c) => [c.data.path, c.files.map((f: any) => f.name)]), [['books', ['a']], ['blog', ['b']], ['', ['c']]]);
});

test('delete ignores an incoming file.path', async () => {
  const { provider, deleted } = fake();
  await provider.delete({ url: 'https://h/cms/books/a.png', path: 'blog' });
  await provider.delete({ url: 'https://h/cms/a.png', path: 'blog' });
  assert.deepEqual(deleted.map((f) => f.path), ['books', '']);
});
