import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// cms F12 (LP-52 stage 2): Page.code is mandatory, unique across sites, shared by all locales. Behaviour proof against a live DB: scripts/verify-page-code-required.mjs
const code = JSON.parse(readFileSync(new URL('../src/api/page/content-types/page/schema.json', import.meta.url), 'utf8')).attributes.code;

test('page code is required, unique, not localized', () => {
  assert.equal(code.required, true);
  assert.equal(code.unique, true);
  assert.equal(code.minLength, 1); // Strapi's `required` alone accepts ''
  assert.equal(code.pluginOptions.i18n.localized, false);
});
