import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, publicId, richBlank } from './lib.mjs';

test('richBlank: tags / nbsp / whitespace only is empty, text is not', () => {
  for (const v of [null, undefined, '', '  ', '<p>&nbsp;</p>', '<p> </p>\r\n']) assert.equal(richBlank(v), true, String(v));
  for (const v of ['Soon..', '<p>x</p>', '<img src="a.jpg">x']) assert.equal(richBlank(v), false, v);
});

test('publicId: motmaina = legacy id, dr_tariq = 100000 + legacy id', () => {
  assert.equal(publicId({ site: { code: 'motmaina' } }, 253), 253);
  assert.equal(publicId({ site: { code: 'dr_tariq' } }, 91), 100091);
});

test('dateOf: valid Date only', () => {
  assert.ok(dateOf(new Date('2022-04-13T12:32:33Z')));
  assert.equal(dateOf(null), undefined);
  assert.equal(dateOf(new Date('invalid')), undefined);
});
