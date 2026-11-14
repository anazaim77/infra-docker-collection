// cms F14 follow-up (LP-54): legacy `site` value -> site codes + site_ord. The DB side is proven by `npm run verify:site-to-sites-migration`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSite, linksOf } from './site-links.ts';

test('linksOf maps the legacy site value', () => {
  assert.deepEqual(linksOf('motmaina'), [['motmaina', 1]]);
  assert.deepEqual(linksOf('dr_tariq'), [['dr_tariq', 1]]);
  assert.deepEqual(linksOf('both'), [['motmaina', 1], ['dr_tariq', 2]]);
  assert.deepEqual(linksOf(null), []);
  assert.deepEqual(linksOf('other'), []);
});

test('defaultSite: type rule first, then legacy ids, else motmaina', () => {
  for (const u of ['api::video-program.video-program', 'api::video-episode.video-episode', 'api::video-category.video-category']) assert.equal(defaultSite(u, 5, null)[0], 'dr_tariq');
  for (const u of ['api::consultation-library.consultation-library', 'api::consultation-library-category.consultation-library-category']) assert.equal(defaultSite(u, null, 5)[0], 'motmaina');
  assert.equal(defaultSite('api::blog.blog', null, 5)[0], 'dr_tariq');
  assert.equal(defaultSite('api::blog.blog', 7, null)[0], 'motmaina');
  assert.equal(defaultSite('api::blog.blog', 7, 5)[0], 'motmaina');
  assert.equal(defaultSite('api::blog.blog', null, null)[0], 'motmaina');
  assert.equal(defaultSite('api::book.book')[0], 'motmaina');
  assert.equal(defaultSite('api::blog.blog', undefined, 0)[0], 'dr_tariq'); // id 0 is still an id
});
