import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
const a = schema.attributes;

test('partner is localized, draftAndPublish, site-scoped', () => {
  assert.equal(schema.options.draftAndPublish, true);
  assert.equal(schema.pluginOptions.i18n.localized, true);
  assert.equal(a.sites.type, 'relation');
  assert.equal(a.sites.relation, 'manyToMany');
  assert.equal(a.sites.target, 'api::site.site');
  assert.equal(a.sites.required, true);
  assert.equal(a.sites.pluginOptions.i18n.localized, false);
});

test('partner fields: slug, name, logo, alt, url, sort_order', () => {
  assert.equal(a.slug.required, true);
  assert.equal(a.slug.unique, true);
  assert.equal(a.slug.pluginOptions.i18n.localized, false);
  assert.equal(a.name.required, true);
  assert.equal(a.name.pluginOptions.i18n.localized, true);
  assert.equal(a.logo.type, 'media');
  assert.equal(a.logo.required, true);
  assert.equal(a.logo.multiple, false);
  assert.equal(a.alt?.required, undefined);
  assert.equal(a.alt.pluginOptions.i18n.localized, true);
  assert.equal(a.url?.required, undefined);
  assert.equal(a.url.pluginOptions.i18n.localized, false);
  assert.equal(a.sort_order.type, 'integer');
  assert.equal(a.sort_order.pluginOptions.i18n.localized, false);
});
