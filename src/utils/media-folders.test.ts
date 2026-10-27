// Bucket key prefix helpers (cms M2.6). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prefixFromUrl, slug } from './media-folders.ts';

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
