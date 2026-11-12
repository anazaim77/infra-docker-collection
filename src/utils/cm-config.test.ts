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
