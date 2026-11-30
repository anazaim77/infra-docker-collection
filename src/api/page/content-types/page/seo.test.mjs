import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
const seoFill = readFileSync(new URL('../../../../utils/seo-fill.ts', import.meta.url), 'utf8');

test('page has optional localized shared.seo (same component as blog/news)', () => {
  const seo = page.attributes.seo;
  assert.equal(seo.type, 'component');
  assert.equal(seo.component, 'shared.seo');
  assert.equal(seo.repeatable, false);
  assert.equal(seo.required, undefined);
  assert.equal(seo.pluginOptions.i18n.localized, true);
});

test('seo-fill middleware still only targets blog and news-item (not page)', () => {
  assert.match(seoFill, /const TYPES = \['api::blog\.blog', 'api::news-item\.news-item'\]/);
  assert.doesNotMatch(seoFill, /api::page\.page/);
});
