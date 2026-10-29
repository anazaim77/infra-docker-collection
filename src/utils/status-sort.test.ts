import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteStatusSort } from './status-sort.ts';

// SQL as built by @strapi/database 5.59 buildStatusSortExpression
const orig = (loc: boolean) =>
  `CASE WHEN NOT EXISTS(SELECT 1 FROM ?? sub WHERE sub.document_id = t0.document_id AND sub.published_at IS NOT NULL${loc ? ' AND sub.locale = t0.locale' : ''}) THEN 0 WHEN t0.updated_at > (SELECT MAX(sub.updated_at) FROM ?? sub WHERE sub.document_id = t0.document_id AND sub.published_at IS NOT NULL${loc ? ' AND sub.locale = t0.locale' : ''}) THEN 1 ELSE 2 END`;

test('rewrites the status sort (i18n and plain)', () => {
  for (const loc of [true, false]) {
    const r = rewriteStatusSort(orig(loc), ['blogs', 'blogs'])!;
    assert.ok(r && !/EXISTS/.test(r.sql) && !/\bsub\b/.test(r.sql));
    assert.equal(r.sql.includes('t0.locale'), loc);
    assert.equal((r.sql.match(/\?\?/g) || []).length, r.bindings.length);
    assert.deepEqual(r.bindings, ['blogs', 'blogs', 'blogs']);
  }
});

test('leaves other raw sql alone', () => {
  assert.equal(rewriteStatusSort('select 1', []), null);
  assert.equal(rewriteStatusSort('CASE WHEN x THEN 0 END', ['t']), null);
});
