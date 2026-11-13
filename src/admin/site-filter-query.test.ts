import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_TYPES as ADMIN_TYPES } from './site-types.ts';
import { SITE_TYPES } from '../utils/site-sync.ts';
import { siteFromQuery, withSite } from './site-filter-query.ts';

const q = { page: '3', sort: 'title:ASC', _q: 'abc', filters: { $and: [{ title: { $contains: 'x' } }] } };

test('build then parse round trip (value is encoded for the URL writer)', () => {
  const n = withSite(q, 'Dr. Tariq & Co');
  assert.deepEqual(n.filters.$and[1], { sites: { name: { $eq: 'Dr.%20Tariq%20%26%20Co' } } });
  // the router decodes once on the way back
  const back = { ...n, filters: { $and: [n.filters.$and[0], { sites: { name: { $eq: decodeURIComponent(n.filters.$and[1].sites.name.$eq) } } }] } };
  assert.equal(siteFromQuery(back), 'Dr. Tariq & Co');
});

test('keeps other params, resets page, replaces its own filter', () => {
  const n = withSite(withSite(q, 'Motmaina'), 'Dr. Tariq');
  assert.equal(n.page, '1');
  assert.equal(n.sort, 'title:ASC');
  assert.equal(n._q, 'abc');
  assert.equal(n.filters.$and.length, 2);
  assert.deepEqual(n.filters.$and[0], { title: { $contains: 'x' } });
  assert.equal(n.filters.$and[1].sites.name.$eq, 'Dr.%20Tariq');
});

test('all sites removes the filter, and the empty filters key', () => {
  assert.deepEqual(withSite(q, '').filters, q.filters);
  const only = withSite({ page: '2' }, 'Motmaina');
  assert.deepEqual(withSite(only, '').filters, undefined);
  assert.equal(siteFromQuery({}), '');
  assert.equal(siteFromQuery(q), '');
});

test('a built-in sites chip is replaced too', () => {
  const n = withSite({ filters: { $and: [{ sites: { name: { $eq: 'Old' } } }] } }, 'New');
  assert.equal(n.filters.$and.length, 1);
});

test('admin copy of the site type list equals the server one', () => {
  assert.deepEqual(ADMIN_TYPES, SITE_TYPES);
});
