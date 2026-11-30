import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const qa = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
const q = JSON.parse(readFileSync(new URL('../../../question/content-types/question/schema.json', import.meta.url), 'utf8'));

test('question is localized with CKEditor answer and sites', () => {
  assert.equal(q.pluginOptions.i18n.localized, true);
  assert.equal(q.options.draftAndPublish, true);
  assert.equal(q.attributes.question.required, true);
  assert.equal(q.attributes.question.pluginOptions.i18n.localized, true);
  assert.equal(q.attributes.answer.customField, 'plugin::ckeditor5.CKEditor');
  assert.equal(q.attributes.answer.required, true);
  assert.equal(q.attributes.sites.required, true);
});

test('question-answer is NOT localized (one list per url+site for both languages)', () => {
  assert.equal(qa.pluginOptions.i18n.localized, false);
  assert.equal(qa.options.draftAndPublish, true);
  assert.equal(qa.attributes.url.required, true);
  assert.equal(qa.attributes.order.required, true);
  assert.equal(qa.attributes.questions.relation, 'manyToMany');
  assert.equal(qa.attributes.questions.target, 'api::question.question');
  assert.equal(qa.attributes.sites.required, true);
});
