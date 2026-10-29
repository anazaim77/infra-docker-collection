import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictQuery, visibilityOf, visibilityPatch } from './publish-rules.ts';

const now = new Date('2026-10-29T12:00:00Z');

test('visibilityOf: future = scheduled, past / null = live', () => {
  assert.equal(visibilityOf('2026-10-30T00:00:00Z', now), 'scheduled');
  assert.equal(visibilityOf('2026-10-29T11:59:59Z', now), 'live');
  assert.equal(visibilityOf(null, now), 'live');
  assert.equal(visibilityOf(undefined, now), 'live');
});

test('restrictQuery: adds the live filter, keeps user filters, leaves status=draft alone', () => {
  const live = { $or: [{ published_date: { $null: true } }, { published_date: { $lte: now.toISOString() } }] };
  assert.deepEqual(restrictQuery({}, now).filters, live);
  assert.deepEqual(restrictQuery({ filters: { slug: 'a' } }, now).filters, { $and: [{ slug: 'a' }, live] });
  assert.equal(restrictQuery({ status: 'published', locale: 'ar' }, now).locale, 'ar');
  const draft = { status: 'draft', filters: { slug: 'a' } };
  assert.deepEqual(restrictQuery(draft, now), draft);
});

test('visibilityPatch: only when the date is written (or on create) and the type has the field', () => {
  const attrs = { visibility: {} };
  assert.deepEqual(visibilityPatch(attrs, 'update', { title: 'x' }), {});
  assert.deepEqual(visibilityPatch(attrs, 'create', {}), { visibility: 'live' });
  assert.equal(visibilityPatch(attrs, 'update', { published_date: '2999-01-01T00:00:00Z' }).visibility, 'scheduled');
  assert.deepEqual(visibilityPatch({}, 'create', {}), {});
});
