'use strict';

// cms F14 follow-up 3 (LP-54): the enumeration column `site` is removed from the 15 content types, `sites` (relation to Site) replaces it.
// User migrations run BEFORE the schema sync, which then DROPS the column `site` (and creates the link tables `<table>_sites_lnk`),
// so the values are saved here first: `bak_f14_site_<table>` = (row_id, document_id, locale, published, site) for every row with a `site`.
// The bootstrap step restoreSiteLinks (src/utils/site-links.ts, after the sync) turns the backup into link rows. The backup tables are
// never dropped by code (rollback source, see README "Sites relation").
// Idempotent: tables without the column (fresh DB, already migrated) are skipped; an existing backup is only topped up with missing rows.
const TABLES = [
  'achievements', 'albums', 'banners', 'blog_categories', 'blogs', 'books', 'consultation_libraries', 'consultation_library_categories',
  'news_categories', 'news_items', 'pages', 'publishers', 'video_categories', 'video_episodes', 'video_programs',
];
const KNOWN = ['motmaina', 'dr_tariq', 'both'];

async function up(knex) {
  for (const table of TABLES) {
    if (!(await knex.schema.hasTable(table)) || !(await knex.schema.hasColumn(table, 'site'))) continue;
    const bak = `bak_f14_site_${table}`;
    const cols = 'id as row_id, document_id, locale, if(published_at is null, 0, 1) as published, site';
    // one statement (a failed create leaves no table); a rerun adds the rows that are missing
    if (!(await knex.schema.hasTable(bak))) await knex.raw(`create table ?? as select ${cols} from ?? where site is not null`, [bak, table]);
    else await knex.raw(`insert into ?? (row_id, document_id, locale, published, site) select ${cols} from ?? t where site is not null and not exists (select 1 from ?? b where b.row_id = t.id)`, [bak, table, bak]);
    // prove the copy is complete before the sync can drop the source column
    const [[{ lost }]] = await knex.raw('select count(*) as lost from ?? t where t.site is not null and not exists (select 1 from ?? b where b.row_id = t.id and b.site = t.site)', [table, bak]);
    if (Number(lost)) throw new Error(`[f14] ${bak} misses ${lost} rows of ${table}: backup incomplete, aborting before the schema sync`);
    const [[{ unknown }]] = await knex.raw(`select count(*) as unknown from ?? where site not in (${KNOWN.map(() => '?').join(',')})`, [bak, ...KNOWN]);
    if (Number(unknown)) console.warn(`[f14] ${table}: ${unknown} rows have a site value that is not motmaina/dr_tariq/both, they stay in ${bak} and get no link`);
  }
}

module.exports = { up };
