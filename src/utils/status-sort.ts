import type { Core } from '@strapi/strapi';

// TiDB rejects Strapi's status-sort ORDER BY ("Column 'document_id' in field list is ambiguous", cms M3.14): a
// correlated subquery in ORDER BY on a SELECT that lists a column twice (Strapi selects `t0.*` plus `t0.id`,
// `t0.document_id`). MySQL accepts it. The same ranking (0 draft, 1 modified, 2 published) as uncorrelated IN
// subqueries works on both, so rewrite only that expression, built by @strapi/database order-by.js (5.59).
const STATUS_SORT = /^CASE WHEN NOT EXISTS\(SELECT 1 FROM \?\? sub WHERE sub\.document_id = (\w+)\.document_id AND sub\.published_at IS NOT NULL( AND sub\.locale = \w+\.locale)?\) THEN 0 /;

export function rewriteStatusSort(sql: string, bindings: unknown[] | undefined): { sql: string; bindings: unknown[] } | null {
  const m = typeof sql === 'string' && STATUS_SORT.exec(sql);
  if (!m || !bindings?.length) return null;
  const [t0] = bindings;
  const a = m[1];
  if (m[2]) {
    return {
      sql:
        `CASE WHEN (${a}.document_id, ${a}.locale) NOT IN (SELECT p.document_id, p.locale FROM ?? p WHERE p.published_at IS NOT NULL) THEN 0 ` +
        `WHEN (${a}.document_id, ${a}.locale) IN (SELECT d.document_id, d.locale FROM ?? d JOIN ?? p ON p.document_id = d.document_id AND p.locale = d.locale AND p.published_at IS NOT NULL AND d.updated_at > p.updated_at) THEN 1 ELSE 2 END`,
      bindings: [t0, t0, t0],
    };
  }
  return {
    sql:
      `CASE WHEN ${a}.document_id NOT IN (SELECT p.document_id FROM ?? p WHERE p.published_at IS NOT NULL) THEN 0 ` +
      `WHEN ${a}.document_id IN (SELECT d.document_id FROM ?? d JOIN ?? p ON p.document_id = d.document_id AND p.published_at IS NOT NULL AND d.updated_at > p.updated_at) THEN 1 ELSE 2 END`,
    bindings: [t0, t0, t0],
  };
}

export function registerStatusSortFix(strapi: Core.Strapi) {
  const conn: any = strapi.db?.connection;
  // loud on purpose: a Strapi/Knex upgrade must not silently disable the fix (see status-sort.test.ts)
  if (typeof conn?.raw !== 'function') throw new Error('status-sort fix: strapi.db.connection.raw not found, cannot register (cms M3.14)');
  const raw = conn.raw.bind(conn);
  Object.defineProperty(conn, 'raw', { // knex defines `raw` read-only
    configurable: true,
    value: (sql: string, bindings?: unknown[]) => {
      const r = rewriteStatusSort(sql, bindings);
      return r ? raw(r.sql, r.bindings) : raw(sql, bindings);
    },
  });
}
