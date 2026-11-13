// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLabels } from './cm-config.ts';

test('applyLabels sets once, ignores unknown fields', () => {
  const conf = { metadatas: { medical_reference: { edit: { label: 'medical_reference' } } } };
  assert.equal(applyLabels(conf, { medical_reference: 'Medical reference', nope: 'X' }), true);
  assert.equal(conf.metadatas.medical_reference.edit.label, 'Medical reference');
  assert.equal(applyLabels(conf, { medical_reference: 'Medical reference' }), false);
});

import { applyLeadingRows } from './cm-config.ts';

test('applyLeadingRows moves fields first, keeps the rest, is idempotent', () => {
  const f = (name: string, size = 6) => ({ name, size });
  const conf = { layouts: { edit: [[f('slug'), f('sort_order', 4)], [f('site'), f('legacy_id', 4)], [f('legacy_x', 4), f('name')], [f('posts')]] } };
  const rows = [[f('name'), f('slug')], [f('sort_order', 4)]];
  assert.equal(applyLeadingRows(conf, rows), true);
  assert.deepEqual(conf.layouts.edit, [...rows, [f('site'), f('legacy_id', 4)], [f('legacy_x', 4)], [f('posts')]]);
  assert.equal(applyLeadingRows(conf, rows), false);
});

import { applyTrailingRows } from './cm-config.ts';

test('applyTrailingRows moves fields last, keeps the rest, is idempotent', () => {
  const f = (name: string, size = 6) => ({ name, size });
  const conf = { layouts: { edit: [[f('title')], [f('seo', 12)], [f('slug'), f('tags')]] } };
  const rows = [[f('seo', 12)]];
  assert.equal(applyTrailingRows(conf, rows), true);
  assert.deepEqual(conf.layouts.edit, [[f('title')], [f('slug'), f('tags')], ...rows]);
  assert.equal(applyTrailingRows(conf, rows), false);
});
