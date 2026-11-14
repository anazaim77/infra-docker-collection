// cms F14 follow-up (LP-54): legacy `site` value -> site codes + site_ord. The DB side is proven by `npm run verify:site-to-sites-migration`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linksOf } from './site-links.ts';

test('linksOf maps the legacy site value', () => {
  assert.deepEqual(linksOf('motmaina'), [['motmaina', 1]]);
  assert.deepEqual(linksOf('dr_tariq'), [['dr_tariq', 1]]);
  assert.deepEqual(linksOf('both'), [['motmaina', 1], ['dr_tariq', 2]]);
  assert.deepEqual(linksOf(null), []);
  assert.deepEqual(linksOf('other'), []);
});
