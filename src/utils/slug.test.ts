// Parity with backend src/common/utils/slug.util.spec.ts. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, uniqueSlug } from './slug.ts';

test('slugify', () => {
  assert.equal(slugify('How to Manage Anxiety'), 'how-to-manage-anxiety');
  assert.equal(slugify('Motmaina: launches new branch!!'), 'motmaina-launches-new-branch');
  assert.equal(slugify('  -- Hello World -- '), 'hello-world');
  assert.equal(slugify('مرحبا بكم'), 'مرحبا-بكم'); // Arabic kept
});

test('uniqueSlug', () => {
  assert.equal(uniqueSlug('Hello World', new Set()), 'hello-world');
  assert.equal(uniqueSlug('Hello World', new Set(['hello-world'])), 'hello-world2');
  assert.equal(uniqueSlug('Hello World', new Set(['hello-world', 'hello-world2', 'hello-world3'])), 'hello-world4');
  assert.equal(uniqueSlug('', new Set()), '1');
  assert.equal(uniqueSlug('', new Set(['1'])), '2');
  const used = new Set(['hello-world', 'hello-world2']);
  assert.equal(used.has(uniqueSlug('Hello World', used)), false);
  // after 100 tries: random suffix, still unique
  const full = new Set(['hello-world', ...Array.from({ length: 99 }, (_, i) => `hello-world${i + 2}`)]);
  const s = uniqueSlug('Hello World', full);
  assert.equal(full.has(s), false);
  assert.match(s, /^hello-world[a-z0-9]+$/);
});
