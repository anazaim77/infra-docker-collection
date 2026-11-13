import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRT_CODES, defaultCode, pickCode } from './page-codes.mjs';

test('motmaina: String(legacy id); unusable ids give null', () => {
  assert.equal(defaultCode('motmaina', 40), '40');
  assert.equal(defaultCode('motmaina', '7'), '7');
  for (const bad of [null, undefined, 0, -1, '', ' ', 'abc', 1.5]) assert.equal(defaultCode('motmaina', bad), null, String(bad));
});

test('dr_tariq: fixed map, exactly the 9 decided entries; unknown id and other site give null', () => {
  assert.deepEqual(DRT_CODES, { 2: 'resume', 3: 'published-research-3', 4: 'published-research', 8: 'published-research-8', 9: 'page-9', 10: 'page-10', 11: 'publications', 12: 'work-experience', 13: 'page-13' });
  assert.equal(defaultCode('dr_tariq', 2), 'resume');
  assert.equal(defaultCode('dr_tariq', '11'), 'publications');
  assert.equal(defaultCode('dr_tariq', 99), null);
  assert.equal(defaultCode('dr_tariq', null), null);
  assert.equal(defaultCode('other', 2), null);
  assert.equal(new Set(Object.values(DRT_CODES)).size, 9);
});

test('pickCode never overwrites: existing, then legacy code, then default, then null', () => {
  assert.equal(pickCode({ existing: 'about', legacy: 'x', fallback: '5' }), 'about');
  assert.equal(pickCode({ existing: ' ', legacy: ' privacy ', fallback: '5' }), 'privacy');
  assert.equal(pickCode({ existing: null, legacy: null, fallback: '5' }), '5');
  assert.equal(pickCode({ existing: '', legacy: '', fallback: null }), null);
});
