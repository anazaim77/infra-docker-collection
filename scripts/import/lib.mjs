// Shared pieces of the import runner (cms M4.2): report, read-only legacy source, idempotent upsert.
import mysql from 'mysql2/promise';

export const SITES = {
  motmaina: { code: 'motmaina', legacyField: 'legacy_motmaina_id', urlEnv: 'LEGACY_MTM_DATABASE_URL' },
  dr_tariq: { code: 'dr_tariq', legacyField: 'legacy_dr_tariq_id', urlEnv: 'LEGACY_DRT_DATABASE_URL' },
};

// Never selectable from the source (plan §1). Backs up the "explicit column list" rule.
const SECRET_COLS = ['SMTP_Email', 'SMTP_Password', 'SMS_Details', 'app_api_token', 'Google_tag', 'GTag_manager'];

const COUNTERS = ['source_rows', 'created', 'updated', 'skipped', 'missing_files', 'rewritten_images', 'uploaded_files', 'unknown_html_tags'];

/** Report: one row of counters per `<site>.<legacy table>`. Importers do `report.row(site, table).created++`. */
export function makeReport() {
  const rows = {};
  return {
    rows,
    missing: [], // html.mjs: { site, table, legacy_id, src } per file that could not be fetched
    tags: {}, //    html.mjs: '<site>.<table>' -> { unknownTag: count }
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

/** `*_en` all blank -> no en locale row (plan §4). */
export const hasEn = (...values) => values.some((v) => !blank(v));

/**
 * Idempotent upsert of one legacy row (= one document, `ar` + optional `en` locale row).
 * Lookup: `legacyField = legacyId` AND `sites` contains `site`. Found -> update, else create.
 *   ar, en : localized fields per locale (en omitted/null -> no en row)
 *   shared : fields written on every locale row (relations are NOT copied between locales by Strapi, M3.4 note)
 *   published : true -> published, false -> draft (only for draftAndPublish types)
 * Returns the ar document, or null when skipped. Counts into the report row.
 */
export async function upsert(ctx, table, { uid, legacyId, ar, en = null, shared = {}, published = true }) {
  const { strapi, site, report } = ctx;
  const row = report.row(site.code, table);
  const docs = strapi.documents(uid);
  const dp = strapi.contentType(uid).options?.draftAndPublish;
  // draft rows always exist, published rows do not for drafts -> look up the draft or a draft-only document is duplicated
  const status = dp ? { status: 'draft' } : {};
  const withSite = { ...shared, [site.legacyField]: legacyId, sites: [site.documentId] };

  const found = await docs.findFirst({
    locale: 'ar',
    ...status,
    filters: { [site.legacyField]: legacyId, sites: { documentId: site.documentId } },
  });
  const write = dp ? { status: published ? 'published' : 'draft' } : {};

  let documentId;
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
  return { documentId };
}
