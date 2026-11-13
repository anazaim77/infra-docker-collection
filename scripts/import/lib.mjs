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

/** Filter: the entry belongs to the importing site (legacy enumeration OR the sites relation, cms F14 follow-up, LP-54). */
export const onSite = (site) => ({ $or: [{ site: site.code }, { sites: { documentId: site.documentId } }] });

/** legacy id -> documentId of every imported document of `uid` for the current site (for relations). */
export async function idMap(ctx, uid) {
  const { site, strapi } = ctx;
  const rows = await strapi.documents(uid).findMany({
    locale: 'ar', status: 'draft', fields: ['documentId', site.legacyField], limit: 100000,
    filters: onSite(site), // an entry shared with both sites has site NULL, so match the relation too
  });
  return new Map(rows.map((r) => [r[site.legacyField], r.documentId]));
}

/**
 * Mini migration (cms M4.9, `--limit N`): the first N rows of an already id-ordered legacy list, plus every row `keep(x)` says must stay
 * (rows code/backend look up by id or code). No limit -> all rows. source_rows keeps counting the full list.
 */
// --limit N / env LIMIT (cms M4.9): flag present -> its value must be a positive integer (never a silent full import); empty env = unset
export function parseLimit(argv, env) {
  const i = argv.indexOf('--limit');
  const raw = i > -1 ? argv[i + 1] : env.LIMIT;
  if (i === -1 && (raw === undefined || raw === '')) return undefined;
  const n = /^[1-9][0-9]*$/.test(raw ?? '') ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n)) throw new Error(`--limit (or LIMIT) must be a positive integer, got "${raw ?? ''}"`);
  return n;
}
export const limitRows = (ctx, rows, keep) => (ctx.limit ? rows.filter((x, i) => i < ctx.limit || keep?.(x)) : rows);

/** Legacy `Status = 1` = published (cms M3.12). */
export const isPublished = (status) => Number(status) === 1;

/** `*_en` all blank -> no en locale row (plan §4). */
export const hasEn = (...values) => values.some((v) => !blank(v));

const COPY_TYPES = ['string', 'text', 'email', 'enumeration', 'integer', 'biginteger', 'float', 'decimal', 'boolean', 'date', 'datetime', 'time', 'json'];

/**
 * Strapi resolves a relation target in the locale of the row being written, whatever `localized` says on the attribute
 * (cms M3.15: core `getRelationTargetLocale` when source and target types are localized). So an `en` row can only link
 * targets (categories, publisher, ...) that have an `en` row too. Give every such target without one an `en` row
 * copied from its `ar` row (localized scalar fields, slug is regenerated), published when the `ar` row is.
 * Returns the number of rows created.
 */
export async function ensureTargetLocale(strapi, uid, data, locale = 'en') {
  let created = 0;
  for (const [key, attr] of Object.entries(strapi.contentType(uid).attributes)) {
    if (attr.type !== 'relation' || data[key] == null || !strapi.contentType(attr.target)?.pluginOptions?.i18n?.localized) continue;
    const target = strapi.contentType(attr.target);
    const docs = strapi.documents(attr.target);
    const dp = target.options?.draftAndPublish;
    for (const documentId of [data[key]].flat()) {
      if (typeof documentId !== 'string') continue;
      if (await docs.findFirst({ locale, ...(dp && { status: 'draft' }), filters: { documentId } })) continue;
      const ar = await docs.findFirst({ locale: 'ar', ...(dp && { status: 'draft' }), filters: { documentId } });
      if (!ar) continue;
      const copy = {};
      for (const [k, a] of Object.entries(target.attributes)) {
        if (k !== 'slug' && COPY_TYPES.includes(a.type) && a.pluginOptions?.i18n?.localized !== false && ar[k] != null) copy[k] = ar[k];
      }
      await docs.update({ documentId, locale, ...(dp && { status: 'draft' }), data: copy });
      if (dp && (await docs.findFirst({ locale: 'ar', status: 'published', filters: { documentId } }))) await docs.publish({ documentId, locale });
      created++;
    }
  }
  return created;
}

/**
 * Idempotent upsert of one legacy row (= one document, `ar` + optional `en` locale row).
 * Lookup: `legacyField = legacyId` AND the entry is on the importing site (`onSite`: `site` = its code or the `sites` relation contains it). Found -> update, else create.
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
  const withSite = { ...shared, ...(legacyId != null && { [site.legacyField]: legacyId }), site: site.code, ...(date && { published_date: date }) };

  const found = await docs.findFirst({
    locale: 'ar',
    ...status,
    filters: { ...(match ?? { [site.legacyField]: legacyId }), ...onSite(site) }, // an entry an editor shared with both sites is found too
  });
  const write = dp ? { status: 'draft' } : {};

  let documentId;
  try {
  if (found) {
    documentId = found.documentId;
    // additive: never removes a site (the site-sync middleware derives the legacy `site` from the final relation, cms F14, LP-54)
    withSite.sites = { connect: [site.documentId] };
    await docs.update({ documentId, locale: 'ar', ...write, data: { ...withSite, ...ar } });
    row.updated++;
  } else {
    const created = await docs.create({ locale: 'ar', ...write, data: { ...withSite, sites: [site.documentId], ...ar } });
    documentId = created.documentId;
    row.created++;
  }
  // update() creates the en row when missing; relation targets need an en row first (ensureTargetLocale)
  if (en) {
    await ensureTargetLocale(strapi, uid, withSite);
    await docs.update({ documentId, locale: 'en', ...write, data: { ...withSite, ...en } });
  }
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
