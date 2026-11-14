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

export async function restoreSiteLinks(strapi: Core.Strapi, uids: readonly string[]): Promise<Record<string, { inserted: number; unmatched: number }>> {
  const knex = strapi.db.connection;
  const out: Record<string, { inserted: number; unmatched: number }> = {};
  for (const uid of uids) {
    const meta: any = strapi.db.metadata.get(uid as any);
    const bak = `bak_f14_site_${meta.tableName}`;
    if (!(await knex.schema.hasTable(bak))) continue;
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
      out[meta.tableName] = { inserted: Number(res.affectedRows ?? 0), unmatched: Number(n) };
    });
    const r = out[meta.tableName];
    if (r.inserted || r.unmatched) strapi.log.info(`[f14] ${meta.tableName}: ${r.inserted} site links restored from ${bak}${r.unmatched ? `, ${r.unmatched} backup rows without a matching row (deleted since?)` : ''}`);
  }
  return out;
}
