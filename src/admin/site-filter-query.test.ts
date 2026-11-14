import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_TYPES as ADMIN_TYPES } from './site-types.ts';
import { SITE_TYPES } from '../utils/site-sync.ts';
import { sitesFromQuery, withSites } from './site-filter-query.ts';

const q = { page: '3', sort: 'title:ASC', _q: 'abc', filters: { $and: [{ title: { $contains: 'x' } }] } };
const own = (n: any) => n.filters.$and[1].sites.code;

test('0 sites: no sites entry, other filters kept; none left removes the filters key', () => {
  assert.deepEqual(withSites(q, []).filters, q.filters);
  assert.equal(withSites({ page: '2' }, []).filters, undefined);
  assert.deepEqual(sitesFromQuery({}), []);
  assert.deepEqual(sitesFromQuery(q), []);
});

test('1 site: built-in $eq shape; 2 and 3 sites: $in list in order', () => {
  assert.deepEqual(own(withSites(q, ['motmaina'])), { $eq: 'motmaina' });
  assert.deepEqual(own(withSites(q, ['dr_tariq', 'motmaina'])), { $in: ['dr_tariq', 'motmaina'] });
  assert.deepEqual(own(withSites(q, ['a', 'b', 'c'])), { $in: ['a', 'b', 'c'] });
});

test('round trip incl. special characters (writer encodes, router decodes once)', () => {
  const dec = (v: any) => (typeof v === 'string' ? decodeURIComponent(v) : v.map(decodeURIComponent));
  for (const names of [['Dr. Tariq & Co'], ['dr_tariq', 'Motmaina & Co', 'a b.c/d?e=f#g']]) {
    const n = withSites(q, names);
    const [k, v]: any = Object.entries(own(n))[0];
    const back = { ...n, filters: { $and: [n.filters.$and[0], { sites: { code: { [k]: dec(v) } } }] } };
    assert.deepEqual(sitesFromQuery(back), names);
  }
});

test('parses a stored $eq, a built-in chip and an $in given as array or qs object', () => {
  assert.deepEqual(sitesFromQuery({ filters: { $and: [{ sites: { code: { $eq: 'A' } } }] } }), ['A']);
  assert.deepEqual(sitesFromQuery({ filters: { $and: [{ sites: { code: { $in: ['A', 'B'] } } }] } }), ['A', 'B']);
  assert.deepEqual(sitesFromQuery({ filters: { $and: [{ sites: { code: { $in: { 0: 'A', 1: 'B' } } } }] } }), ['A', 'B']);
});

test('keeps other params, resets page, replaces its own entry', () => {
  const n = withSites(withSites(q, ['motmaina', 'dr_tariq']), ['dr_tariq']);
  assert.equal(n.page, '1');
  assert.equal(n.sort, 'title:ASC');
  assert.equal(n._q, 'abc');
  assert.equal(n.filters.$and.length, 2);
  assert.deepEqual(n.filters.$and[0], { title: { $contains: 'x' } });
  assert.deepEqual(own(n), { $eq: 'dr_tariq' });
  // a built-in chip is replaced, not duplicated
  assert.equal(withSites({ filters: { $and: [{ sites: { code: { $eq: 'Old' } } }] } }, ['New']).filters.$and.length, 1);
});

test('a sites filter that cannot be represented is kept', () => {
  const odd = { sites: { code: { $contains: 'x' } } }; // not $eq/$in: foreign too
  const odd2 = { sites: { name: { $contains: 'x' } } };
  assert.deepEqual(withSites({ filters: { $and: [odd2] } }, ['A']).filters.$and[0], odd2);
  const n = withSites({ filters: { $and: [odd] } }, ['A', 'B']);
  assert.deepEqual(n.filters.$and[0], odd);
  assert.equal(n.filters.$and.length, 2);
  assert.deepEqual(sitesFromQuery(n), ['A', 'B']);
});

test('a {name} entry (built-in chip, old URL) is foreign: kept, not read as a selection', () => {
  const chip = { sites: { name: { $eq: 'Motmaina' } } };
  const n = withSites({ filters: { $and: [chip] } }, ['motmaina']);
  assert.deepEqual(n.filters.$and[0], chip);
  assert.deepEqual(sitesFromQuery({ filters: { $and: [chip] } }), []);
  assert.deepEqual(sitesFromQuery(n), ['motmaina']);
});

test('admin copy of the site type list equals the server one', () => {
  assert.deepEqual(ADMIN_TYPES, SITE_TYPES);
});
