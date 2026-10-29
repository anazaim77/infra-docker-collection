// Shared pieces of the import runner (cms M4.2): report, read-only legacy source, idempotent upsert.
import mysql from 'mysql2/promise';
import { rewriteHtml } from './html.mjs';

export const SITES = {
  motmaina: { code: 'motmaina', legacyField: 'legacy_motmaina_id', urlEnv: 'LEGACY_MTM_DATABASE_URL' },
  dr_tariq: { code: 'dr_tariq', legacyField: 'legacy_dr_tariq_id', urlEnv: 'LEGACY_DRT_DATABASE_URL' },
};

// Never selectable from the source (plan §1). Backs up the "explicit column list" rule.
const SECRET_COLS = ['SMTP_Email', 'SMTP_Password', 'SMS_Details', 'app_api_token', 'Google_tag', 'GTag_manager'];

const COUNTERS = ['source_rows', 'created', 'updated', 'skipped', 'missing_files', 'rewritten_images', 'attached_files', 'uploaded_files', 'unknown_html_tags', 'unpublished', 'removed_locales', 'faq_items', 'published'];

/** Report: one row of counters per `<site>.<legacy table>`. Importers do `report.row(site, table).created++`. */
export function makeReport() {
  const rows = {};
  return {
    rows,
    missing: [], // html.mjs: { site, table, legacy_id, src } per file that could not be fetched
    tags: {}, //    html.mjs: '<site>.<table>' -> { unknownTag: count }
    lossy: [], //    M4.4: { site, table, legacy_id, field, value, reason } for values that could not be imported faithfully
    row(site, table) {
      return (rows[`${site}.${table}`] ??= Object.fromEntries(COUNTERS.map((c) => [c, 0])));
    },
  };
}

/** Read-only source: one pool per legacy DB, SELECT with explicit columns only. */
export function makeLegacy() {
  const pools = {};
  const pool = (site) => {
    if (pools[site]) return pools[site];
    const url = process.env[SITES[site].urlEnv];
    if (!url) throw new Error(`${SITES[site].urlEnv} is not set`);
    const p = mysql.createPool({ uri: url, connectionLimit: 2 });
    // defense in depth: the session itself refuses writes
    p.pool.on('connection', (c) => c.query('SET SESSION TRANSACTION READ ONLY'));
    return (pools[site] = p);
  };
  return {
    /** select(site, 'news_categories', ['Category_ID', ...], 'ORDER BY Category_ID') */
    async select(site, table, columns, tail = '') {
      if (!/^\w+$/.test(table) || columns.some((c) => !/^\w+$/.test(c))) throw new Error('bad identifier');
      const bad = columns.filter((c) => SECRET_COLS.includes(c));
      if (bad.length) throw new Error(`refusing to select credential columns: ${bad.join(', ')}`);
      const [rows] = await pool(site).query(`SELECT ${columns.map((c) => `\`${c}\``).join(', ')} FROM \`${table}\` ${tail}`);
      return rows;
    },
    /** Column names of a source table (schemas differ slightly: dr_tariq has no Tiktok). */
    async columns(site, table) {
      const [rows] = await pool(site).query('SELECT column_name AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?', [table]);
      return new Set(rows.map((r) => r.n));
    },
    async close() {
      await Promise.all(Object.values(pools).map((p) => p.end()));
    },
  };
}

export const blank = (v) => v === null || v === undefined || String(v).trim() === '';
export const text = (v) => (blank(v) ? undefined : String(v).trim());

/** Rich text counts as empty when only tags / &nbsp; / whitespace remain. */
export const richBlank = (v) => blank(v) || String(v).replace(/<[^>]*>|&nbsp;/gi, '').trim() === '';
/** Rich-text field: empty -> null, otherwise the HTML after image extraction (cms M4.3). */
export const rich = (ctx, v, opts) => (richBlank(v) ? null : rewriteHtml(ctx, String(v), opts));
/** Legacy TIMESTAMP -> Date (undefined when null/zero). */
export const dateOf = (v) => (v instanceof Date && !Number.isNaN(+v) && +v > 0 ? v : undefined);
/** public_id rule (plan §4): motmaina = legacy id, dr_tariq = 100000 + legacy id. */
export const publicId = (ctx, legacyId) => (ctx.site.code === 'motmaina' ? legacyId : 100000 + legacyId);

/** legacy id -> documentId of every imported document of `uid` for the current site (for relations). */
export async function idMap(ctx, uid) {
  const { site, strapi } = ctx;
  const rows = await strapi.documents(uid).findMany({
    locale: 'ar', status: 'draft', fields: ['documentId', site.legacyField], limit: 100000,
    filters: { sites: { documentId: site.documentId } },
  });
  return new Map(rows.map((r) => [r[site.legacyField], r.documentId]));
}

/** Legacy `Status = 1` = published (cms M3.12). */
export const isPublished = (status) => Number(status) === 1;

/** `*_en` all blank -> no en locale row (plan §4). */
export const hasEn = (...values) => values.some((v) => !blank(v));

/**
 * Idempotent upsert of one legacy row (= one document, `ar` + optional `en` locale row).
 * Lookup: `legacyField = legacyId` AND `sites` contains `site`. Found -> update, else create.
 *   ar, en : localized fields per locale (en omitted/null -> no en row)
 *   shared : fields written on every locale row (relations are NOT copied between locales by Strapi, M3.4 note)
 *   date : legacy TimeStamp/Date -> `published_date` (createdAt / updatedAt / publishedAt keep their system meaning, cms M3.8)
 *   match : extra lookup filters instead of `legacyField = legacyId` (e.g. { code } for rows without a legacy id, { placement })
 *
 * Every write is a draft. `publish: true` (legacy Status = 1, lookups) then publishes all locales (cms M3.12); otherwise a re-import unpublishes
 * a document that is published (all locales). Also removes an `en` row whose source translation became empty (Document Service only).
 * Returns the ar document, or null when skipped. Counts into the report row.
 */
export async function upsert(ctx, table, { uid, legacyId, ar, en = null, shared = {}, date, match, publish = false }) {
  const { strapi, site, report } = ctx;
  const row = report.row(site.code, table);
  const docs = strapi.documents(uid);
  const dp = strapi.contentType(uid).options?.draftAndPublish;
  // draft rows always exist, published rows do not for drafts -> look up the draft or a draft-only document is duplicated
  const status = dp ? { status: 'draft' } : {};
  const withSite = { ...shared, ...(legacyId != null && { [site.legacyField]: legacyId }), sites: [site.documentId], ...(date && { published_date: date }) };

  const found = await docs.findFirst({
    locale: 'ar',
    ...status,
    filters: { ...(match ?? { [site.legacyField]: legacyId }), sites: { documentId: site.documentId } },
  });
  const write = dp ? { status: 'draft' } : {};

  let documentId;
  try {
  if (found) {
    documentId = found.documentId;
    await docs.update({ documentId, locale: 'ar', ...write, data: { ...withSite, ...ar } });
    row.updated++;
  } else {
    const created = await docs.create({ locale: 'ar', ...write, data: { ...withSite, ...ar } });
    documentId = created.documentId;
    row.created++;
  }
  // update() creates the en row when missing; target site must already have an en row (ensureSiteLocales)
  if (en) await docs.update({ documentId, locale: 'en', ...write, data: { ...withSite, ...en } });
  else if (found && (await docs.findFirst({ locale: 'en', ...status, filters: { documentId } }))) {
    await docs.delete({ documentId, locale: 'en' }); // draft + published row of the stale locale
    row.removed_locales++;
  }
  if (dp && publish) {
    await docs.publish({ documentId, locale: '*' });
    row.published++;
  } else if (dp && found && (await strapi.db.query(uid).count({ where: { documentId, publishedAt: { $notNull: true } } }))) {
    await docs.unpublish({ documentId, locale: '*' });
    row.unpublished++;
  }
  } catch (e) {
    // say which legacy row failed (Strapi's message only names the rule)
    e.message = `${site.code}.${table} legacy id ${legacyId ?? JSON.stringify(match)}: ${e.message} ${JSON.stringify(e.details?.errors ?? '')}`;
    throw e;
  }
  return { documentId };
}
