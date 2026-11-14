'use strict';

// cms M6.2: content types lose the many-to-many `sites` relation for a required enumeration `site` (motmaina | dr_tariq).
// User migrations run BEFORE the schema sync, which then drops the old `<table>_sites_lnk` tables (they are tracked),
// so the data has to be carried over here: add the `site` column the sync would add anyway (same varchar(255), the
// sync leaves it alone), fill it from the link, and keep a copy of each link table as `bak_m62_<table>_sites_lnk`.
// cms F14: a link table of a table that already has the `site` column is the new live `sites` relation and is skipped.
// Idempotent: tables without a link table (fresh DB, already migrated) are skipped, rows with `site` set are untouched.
const CODES = ['motmaina', 'dr_tariq'];

async function up(knex) {
  if (!(await knex.schema.hasTable('sites'))) return;
  const [links] = await knex.raw(
    "select table_name as name from information_schema.tables where table_schema = database() and table_name like '%\\_sites\\_lnk'"
  );
  for (const { name: link } of links) {
    const table = link.replace(/_sites_lnk$/, '');
    if (!(await knex.schema.hasTable(table)) || !(await knex.schema.hasColumn(table, 'document_id'))) continue;
    // cms F14 (LP-54): the relation `sites` is back, so `<table>_sites_lnk` is a LIVE link table again. Once
    // the column `site` is there (M6.2 ran, or the schema sync created it): leave the table alone, its rows are new and must not be compared with the old backup.
    if (await knex.schema.hasColumn(table, 'site')) continue;
    const [cols] = await knex.raw(
      "select column_name as name from information_schema.columns where table_schema = database() and table_name = ? and column_name like '%\\_id' and column_name <> 'site_id'",
      [link]
    );
    // unexpected shape: stop the boot before the schema sync drops the table
    if (cols.length !== 1) throw new Error(`[m6.2] ${link}: expected one foreign key column besides site_id, found ${cols.length}`);
    const fk = cols[0].name;

    // one statement (a failed create leaves no table), then prove the copy is complete before the sync can drop the source
    const bak = `bak_m62_${link}`;
    if (!(await knex.schema.hasTable(bak))) await knex.raw('create table ?? as select * from ??', [bak, link]);
    const [[{ src }]] = await knex.raw('select count(*) as src from ??', [link]);
    const [[{ cp }]] = await knex.raw('select count(*) as cp from ??', [bak]);
    if (Number(src) !== Number(cp)) throw new Error(`[m6.2] ${bak} has ${cp} rows, ${link} has ${src}: backup incomplete, aborting before the schema sync`);
    if (!(await knex.schema.hasColumn(table, 'site'))) {
      await knex.schema.alterTable(table, (t) => t.string('site'));
    }
    // one entry = one site; the link sits on any locale row of the document, the value goes to every row
    await knex.raw(
      `update ?? t join (
         select t2.document_id as doc, min(s.code) as code
         from ?? l join ?? t2 on t2.id = l.?? join sites s on s.id = l.site_id
         where s.code in (${CODES.map(() => '?').join(',')})
         group by t2.document_id
       ) x on x.doc = t.document_id
       set t.site = x.code where t.site is null`,
      [table, link, table, fk, ...CODES]
    );
    const [[{ lost }]] = await knex.raw(
      'select count(*) as lost from ?? t where t.site is null and exists (select 1 from ?? l join ?? t2 on t2.id = l.?? where t2.document_id = t.document_id)',
      [table, link, table, fk]
    );
    if (Number(lost)) throw new Error(`[m6.2] ${table}: ${lost} rows have a site link that could not be backfilled (unknown site code?), aborting before the schema sync`);
    const [[{ n }]] = await knex.raw('select count(*) as n from ?? where site is null', [table]);
    if (Number(n)) console.warn(`[m6.2] ${table}: ${n} rows without a site link, set site in the admin (required)`);
  }
}

module.exports = { up };
