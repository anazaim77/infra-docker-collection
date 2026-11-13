import test from 'node:test';
import assert from 'node:assert/strict';
import { relationCountAfter as n } from './single-relation.ts';

const a = { id: 1, documentId: 'a' };

test('replace payloads', () => {
  assert.equal(n([], null), 0);
  assert.equal(n([a], []), 0);
  assert.equal(n([], 'a'), 1);
  assert.equal(n([], 7), 1);
  assert.equal(n([], ['a', 'b']), 2);
  assert.equal(n([a], { set: ['b'] }), 1);
  assert.equal(n([], { set: ['a', 'b'] }), 2);
  assert.equal(n([], ['a', 'a']), 1);
});

test('connect / disconnect on an existing value', () => {
  assert.equal(n([], { connect: ['a'] }), 1);
  assert.equal(n([], { connect: ['a', 'b'] }), 2);
  assert.equal(n([a], { connect: ['b'] }), 2); // second without disconnect
  assert.equal(n([a], { connect: ['b'], disconnect: ['a'] }), 1); // replace
  assert.equal(n([a], { connect: [{ id: 2 }], disconnect: [{ id: 1 }] }), 1);
  assert.equal(n([a], { disconnect: [{ documentId: 'a' }] }), 0); // clear
  assert.equal(n([a], { connect: [{ documentId: 'a', id: 1 }] }), 1); // same value again
  assert.equal(n([a], { connect: ['b'], disconnect: ['zzz'] }), 2);
});
