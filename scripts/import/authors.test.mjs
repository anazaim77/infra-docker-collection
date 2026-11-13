import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorName, authorKey, makeAuthorResolver } from './authors.mjs';

const fakeStrapi = (existing = []) => {
  const rows = [...existing];
  return { rows, documents: () => ({ findMany: async () => rows, create: async ({ data }) => { const r = { documentId: `d${rows.length + 1}`, ...data }; rows.push(r); return r; } }) };
};

test('authorName trims, empty and non-strings are null', () => {
  assert.equal(authorName('  د. طارق  '), 'د. طارق');
  for (const v of ['', '   ', null, undefined, 5]) assert.equal(authorName(v), null);
});

test('resolver: same name with different spacing/case reuses one Author, empty is null, existing Authors are found', async () => {
  const s = fakeStrapi([{ documentId: 'old', name: 'Dr Ali' }]);
  const resolve = await makeAuthorResolver(s);
  assert.equal(await resolve('  dr ali '), 'old');
  const a = await resolve(' مركز مطمئنة'), b = await resolve('مركز مطمئنة  ');
  assert.equal(a, b);
  assert.equal(await resolve('  '), null);
  assert.equal(await resolve(null), null);
  assert.equal(resolve.created, 1);
  assert.equal(s.rows.length, 2);
  assert.equal(authorKey('Ab'), authorKey('aB'));
});

test('resolver: over-long name goes to lossy, dry run creates nothing', async () => {
  const s = fakeStrapi();
  const seen = [];
  const resolve = await makeAuthorResolver(s, { dry: true });
  assert.equal(await resolve('x'.repeat(256), (...a) => seen.push(a)), null);
  assert.match(await resolve('new'), /^dry:/);
  assert.equal(resolve.created, 1);
  assert.equal(s.rows.length, 0);
  assert.equal(seen.length, 1);
});
