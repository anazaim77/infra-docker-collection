import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteStatusSort, registerStatusSortFix } from './status-sort.ts';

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

// Regression guard for the connection.raw monkey-patch: uses the REAL Strapi order-by helper and a REAL knex
// (mysql2 dialect, never connects), so a Strapi/Knex upgrade that changes the SQL or bypasses connection.raw fails here.
test('registered fix rewrites the real Strapi status sort (ASC/DESC, i18n and plain)', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const { buildStatusSortExpression } = req('@strapi/database/dist/query/helpers/order-by.js');
  const knex = req('knex')({ client: 'mysql2' });
  registerStatusSortFix({ db: { connection: knex } } as any);
  const db = { connection: knex };
  for (const i18n of [true, false]) {
    for (const order of ['asc', 'desc']) {
      const col = buildStatusSortExpression(db, 'blogs', 't0', i18n);
      const sql = knex.select('*').from('blogs as t0').orderBy([{ column: col, order }]).toString();
      assert.ok(!/EXISTS|\bsub\b/.test(sql), `not rewritten: ${sql}`);
      assert.match(sql, /order by CASE WHEN .* NOT IN \(SELECT p\.document_id/);
      assert.ok(sql.endsWith(`END ${order}`), sql);
      assert.equal(sql.includes('t0.locale'), i18n);
      assert.ok(!sql.includes('??'), 'unresolved binding');
    }
  }
});

test('registration throws loudly when the hook point is missing', () => {
  assert.throws(() => registerStatusSortFix({ db: { connection: {} } } as any), /status-sort fix/);
  assert.throws(() => registerStatusSortFix({ db: {} } as any), /status-sort fix/);
});
