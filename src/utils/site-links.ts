import type { Core } from '@strapi/strapi';

// cms F14 follow-up 3 (LP-54): turns the backup of the dropped column `site` (database/migrations/2026.11.14*, `bak_f14_site_<table>`) into rows of
// the link tables of the relation `sites`, in the format Strapi writes itself: one link row per document ROW (draft and published, every locale),
// pointing to the Site row of the SAME locale (Site has no draft/publish), `site_ord` 1 (2 for the second site of a legacy `both`).
// `uids` = SITE_TYPES (passed in so this file has no relative import and stays loadable by the node runner).
// Idempotent and additive: `insert ignore` of rows that are missing; existing links are never changed or removed; no backup table -> nothing to do.
// Rows are matched by (document_id, locale, published), not by id. A Site row missing for a locale falls back to `ar`.
export const MAP = [['motmaina', 'motmaina', 1], ['dr_tariq', 'dr_tariq', 1], ['both', 'motmaina', 1], ['both', 'dr_tariq', 2]] as const;

/** legacy `site` value -> [site code, site_ord][] (unknown value / NULL -> none) */
export const linksOf = (site: string | null | undefined): [string, number][] => MAP.filter((m) => m[0] === site).map((m) => [m[1], m[2]]);

// DEFAULTS CHOSEN, Fajar to confirm (cms F14 follow-up 4, LP-54): `sites` is required, so a row that has NO link after the restore above (its old `site` was NULL,
// an unknown value, or it never had a backup) gets ONE site by this rule: video-* -> dr_tariq, consultation-library* -> motmaina (those models belong to one site);
// every other type: only a dr_tariq legacy id -> dr_tariq, a motmaina legacy id -> motmaina, else motmaina (the default X-Site). Returns [site code, rule name].
export const defaultSite = (uid: string, legacyMotmaina?: unknown, legacyDrTariq?: unknown): [string, string] => {
  if (/^api::video-/.test(uid)) return ['dr_tariq', 'type video-*'];
  if (/^api::consultation-library/.test(uid)) return ['motmaina', 'type consultation-library*'];
  const has = (v: unknown) => v !== null && v !== undefined;
  if (has(legacyDrTariq) && !has(legacyMotmaina)) return ['dr_tariq', 'legacy dr_tariq id only'];
  if (has(legacyMotmaina)) return ['motmaina', 'legacy motmaina id'];
  return ['motmaina', 'default motmaina'];
};

type Result = { inserted: number; unmatched: number; defaulted: Record<string, number> };

export async function restoreSiteLinks(strapi: Core.Strapi, uids: readonly string[]): Promise<Record<string, Result>> {
  const knex = strapi.db.connection;
  const out: Record<string, Result> = {};
  for (const uid of uids) {
    const meta: any = strapi.db.metadata.get(uid as any);
    const bak = `bak_f14_site_${meta.tableName}`;
    if (!(await knex.schema.hasTable(bak))) {
      out[meta.tableName] = { inserted: 0, unmatched: 0, defaulted: await defaultLinks(strapi, uid, meta) };
      continue;
    }
    const jt = meta.attributes.sites.joinTable;
    const pairs = MAP.map(() => 'select ? as val, ? as code, ? as ord').join(' union all ');
    const pairArgs = MAP.flatMap((m) => [...m]);
    const rowMatch = 't.document_id = b.document_id and t.locale <=> b.locale and (t.published_at is not null) = (b.published = 1)';
    const siteOf = 'select s2.id from sites s2 where s2.code = m.code order by s2.locale <=> t.locale desc, s2.locale = \'ar\' desc, s2.id limit 1';
    await knex.transaction(async (trx) => {
      const [res]: any = await trx.raw(
        `insert ignore into ?? (??, ??, ??)
         select t.id, s.id, m.ord from ?? b join ?? t on ${rowMatch} join (${pairs}) m on m.val = b.site join sites s on s.id = (${siteOf})`,
        [jt.name, jt.joinColumn.name, jt.inverseJoinColumn.name, jt.orderColumnName, bak, meta.tableName, ...pairArgs]
      );
      const [[{ n }]]: any = await trx.raw(
        `select count(*) as n from ?? b where b.site in (${MAP.map(() => '?').join(',')}) and not exists (select 1 from ?? t where ${rowMatch})`,
        [bak, ...MAP.map((m) => m[0]), meta.tableName]
      );
      out[meta.tableName] = { inserted: Number(res.affectedRows ?? 0), unmatched: Number(n), defaulted: {} };
    });
    const r = out[meta.tableName];
    r.defaulted = await defaultLinks(strapi, uid, meta);
    if (r.inserted || r.unmatched) strapi.log.info(`[f14] ${meta.tableName}: ${r.inserted} site links restored from ${bak}${r.unmatched ? `, ${r.unmatched} backup rows without a matching row (deleted since?)` : ''}`);
  }
  return out;
}

/** every row of the table without a link gets the site of `defaultSite` (same locale, else `ar`; insert ignore, linked rows untouched). Returns counts per rule. */
async function defaultLinks(strapi: Core.Strapi, uid: string, meta: any): Promise<Record<string, number>> {
  const knex = strapi.db.connection;
  const jt = meta.attributes.sites.joinTable;
  const col = (a: string) => meta.attributes[a]?.columnName;
  const [mtm, drt] = [col('legacy_motmaina_id'), col('legacy_dr_tariq_id')];
  const rows: any[] = (await knex.raw(
    `select t.id, t.locale${mtm ? ', t.?? as mtm' : ''}${drt ? ', t.?? as drt' : ''} from ?? t where not exists (select 1 from ?? l where l.?? = t.id)`,
    [...(mtm ? [mtm] : []), ...(drt ? [drt] : []), meta.tableName, jt.name, jt.joinColumn.name]
  ))[0];
  const counts: Record<string, number> = {};
  if (!rows.length) return counts;
  const sites: any[] = (await knex.raw('select id, code, locale from sites order by id'))[0];
  const pick = (code: string, locale: string | null) => {
    const of = sites.filter((s) => s.code === code);
    return (of.find((s) => s.locale === locale) ?? of.find((s) => s.locale === 'ar') ?? of[0])?.id;
  };
  const links: number[][] = [];
  let noSite = 0;
  for (const r of rows) {
    const [code, rule] = defaultSite(uid, r.mtm, r.drt);
    const site = pick(code, r.locale);
    if (!site) { noSite++; continue; }
    links.push([r.id, site, 1]);
    counts[`${code} (${rule})`] = (counts[`${code} (${rule})`] ?? 0) + 1;
  }
  if (links.length) await knex.raw(`insert ignore into ?? (??, ??, ??) values ${links.map(() => '(?, ?, ?)').join(', ')}`, [jt.name, jt.joinColumn.name, jt.inverseJoinColumn.name, jt.orderColumnName, ...links.flat()]);
  const list = Object.entries(counts).map(([k, v]) => `${v} x ${k}`).join(', ');
  if (list || noSite) strapi.log.warn(`[f14] ${meta.tableName}: rows without a site defaulted: ${list || 'none'}${noSite ? `; ${noSite} rows could not be defaulted (Site row missing)` : ''} (DEFAULTS CHOSEN, see README "Sites relation")`);
  return counts;
}
