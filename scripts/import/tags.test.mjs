import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTags, tagIds } from './tags.mjs';

test('splitTags: trim, dedupe case-insensitively, keep Arabic, count empties', () => {
  assert.deepEqual(splitTags('  القلق,   مركز مطمئنة ,Anxiety, anxiety,,الأرق;'), { tags: ['القلق', 'مركز مطمئنة', 'Anxiety', 'الأرق'], empty: 2 });
  assert.deepEqual(splitTags('a،b'), { tags: ['a', 'b'], empty: 0 });
  assert.deepEqual(splitTags(null), { tags: [], empty: 0 });
  assert.deepEqual(splitTags('  '), { tags: [], empty: 0 });
});

test('tagIds: reports empty tokens, also for separator-only values', async () => {
  const ctx = { strapi: { documents: () => ({ findMany: async () => [] }) }, report: {}, site: {} };
  const seen = [];
  const lossy = (f, v, r) => seen.push([f, v, r]);
  assert.deepEqual(await tagIds(ctx, ',,', lossy), []);
  assert.deepEqual(seen, [['Tags', ',,', '3 empty token(s) ignored']]);
  seen.length = 0;
  await tagIds(ctx, '  ', lossy);
  assert.equal(seen.length, 0);
});
