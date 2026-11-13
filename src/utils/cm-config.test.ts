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

import { applyAuthorLayout } from './cm-config.ts';

test('applyAuthorLayout: author_ref takes the string slot, reviewers after, author parked; idempotent', () => {
  const f = (name: string, size = 6) => ({ name, size });
  const mk = () => ({ layouts: { edit: [[f('title')], [f('cover_image'), f('author')], [f('tags')], [f('seo', 12)], [f('author_ref'), f('reviewers')]] } });
  const conf = mk();
  assert.equal(applyAuthorLayout(conf, true), true);
  assert.deepEqual(conf.layouts.edit, [[f('title')], [f('cover_image'), f('author_ref')], [f('reviewers')], [f('author')], [f('tags')], [f('seo', 12)]]);
  assert.equal(applyAuthorLayout(conf, true), false);
  // no reviewers (library / video program), field order after Strapi appended the new relation at the end
  const lib = { layouts: { edit: [[f('title')], [f('author'), f('x')], [f('author_ref')]] } };
  assert.equal(applyAuthorLayout(lib, false), true);
  assert.deepEqual(lib.layouts.edit, [[f('title')], [f('author_ref'), f('x')], [f('author')]]);
  assert.equal(applyAuthorLayout(lib, false), false);
});
