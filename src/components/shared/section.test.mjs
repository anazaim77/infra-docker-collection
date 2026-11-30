import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const section = JSON.parse(readFileSync(new URL('./section.json', import.meta.url), 'utf8'));
const sub = JSON.parse(readFileSync(new URL('./sub-section.json', import.meta.url), 'utf8'));

test('shared.section keeps title required and adds optional code, image, icon, sub_sections', () => {
  const a = section.attributes;
  assert.equal(a.title.required, true);
  assert.equal(a.legacy_id.type, 'integer');
  assert.equal(a.content.customField, 'plugin::ckeditor5.CKEditor');
  assert.equal(a.code?.required, undefined);
  assert.equal(a.code?.type, 'string');
  assert.equal(a.image?.type, 'media');
  assert.equal(a.image?.multiple, false);
  assert.equal(a.image?.required, false);
  assert.equal(a.icon?.type, 'media');
  assert.equal(a.icon?.multiple, false);
  assert.equal(a.sub_sections?.type, 'component');
  assert.equal(a.sub_sections?.repeatable, true);
  assert.equal(a.sub_sections?.component, 'shared.sub-section');
  assert.equal(a.sub_sections?.required, undefined);
});

test('shared.sub-section has code, title, content, image, icon and no nested sub_sections', () => {
  const a = sub.attributes;
  assert.equal(a.title.required, true);
  assert.equal(a.code?.type, 'string');
  assert.equal(a.code?.required, undefined);
  assert.equal(a.content.customField, 'plugin::ckeditor5.CKEditor');
  assert.equal(a.image?.type, 'media');
  assert.equal(a.icon?.type, 'media');
  assert.equal(a.sub_sections, undefined);
});
