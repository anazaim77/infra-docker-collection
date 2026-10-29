import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTags } from './tags.mjs';

test('splitTags: trim, dedupe case-insensitively, keep Arabic, count empties', () => {
  assert.deepEqual(splitTags('  القلق,   مركز مطمئنة ,Anxiety, anxiety,,الأرق;'), { tags: ['القلق', 'مركز مطمئنة', 'Anxiety', 'الأرق'], empty: 2 });
  assert.deepEqual(splitTags('a،b'), { tags: ['a', 'b'], empty: 0 });
  assert.deepEqual(splitTags(null), { tags: [], empty: 0 });
  assert.deepEqual(splitTags('  '), { tags: [], empty: 0 });
});
