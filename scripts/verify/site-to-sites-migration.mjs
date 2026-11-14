// cms F14 follow-up proof (LP-54): database/migrations/2026.11.14T00.00.00.site-to-sites-backup.js + restoreSiteLinks (src/utils/site-links.ts)
// before/after on a THROWAWAY database `cms_f14_proof_<rand>` inside the container cms-import-mysql-1 (password read from the container env, never printed).
// Run: npm run verify:site-to-sites-migration   (needs docker; touches no other database; drops its database at the end, also on failure)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { connect, createDb, dropDb, recorder } from './throwaway-db.mjs';
import { SITE_TYPES } from '../../src/utils/site-sync.ts';
import { restoreSiteLinks } from '../../src/utils/site-links.ts';

const require = createRequire(import.meta.url);
const { up } = require(fileURLToPath(new URL('../../database/migrations/2026.11.14T00.00.00.site-to-sites-backup.js', import.meta.url)));
const CONTAINER = 'cms-import-mysql-1';
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
const port = Number(docker('port', CONTAINER, '3306/tcp').split('\n')[0].split(':').pop());
const c = { host: '127.0.0.1', port, user: 'root', password: docker('exec', CONTAINER, 'printenv', 'MYSQL_ROOT_PASSWORD') };

const TABLE_OF = {
  'api::achievement.achievement': 'achievements', 'api::album.album': 'albums', 'api::banner.banner': 'banners', 'api::blog-category.blog-category': 'blog_categories',
  'api::blog.blog': 'blogs', 'api::book.book': 'books', 'api::consultation-library-category.consultation-library-category': 'consultation_library_categories',
  'api::consultation-library.consultation-library': 'consultation_libraries', 'api::news-category.news-category': 'news_categories', 'api::news-item.news-item': 'news_items',
  'api::page.page': 'pages', 'api::publisher.publisher': 'publishers', 'api::video-category.video-category': 'video_categories', 'api::video-episode.video-episode': 'video_episodes',
  'api::video-program.video-program': 'video_programs',
};
const SITES = [['motmaina', 'ar'], ['dr_tariq', 'ar'], ['motmaina', 'en'], ['dr_tariq', 'en']]; // site ids 1..4
// seed rows: [document, locale, published, site, existing link (code) or null]
const SEED = [
  ['d1', 'ar', 0, 'motmaina'], ['d1', 'ar', 1, 'motmaina'], ['d1', 'en', 0, 'motmaina'], ['d1', 'en', 1, 'motmaina'],
  ['d2', 'ar', 0, 'dr_tariq'], ['d2', 'ar', 1, 'dr_tariq'],
  ['d3', 'ar', 0, 'both'], ['d3', 'ar', 1, 'both'], ['d3', 'en', 0, 'both'],
  ['d4', 'ar', 0, null], ['d4', 'ar', 1, null],
  ['d5', 'ar', 0, 'dr_tariq', 'dr_tariq'], ['d5', 'ar', 1, 'dr_tariq'], // link already there (must not be duplicated)
  ['d6', 'ar', 0, 'motmaina', 'dr_tariq'], // editor link that differs: kept, the restored one is added
  ['d7', 'ar', 0, 'other'], // unknown value: backed up, no link
];
if (JSON.stringify(Object.keys(TABLE_OF).sort()) !== JSON.stringify([...SITE_TYPES].sort())) throw new Error('TABLE_OF differs from SITE_TYPES');
const siteId = (code, locale) => SITES.findIndex((s) => s[0] === code && s[1] === locale) + 1;

const t = recorder();
const db = `cms_f14_proof_${randomBytes(4).toString('hex')}`;
let k;
let failed = 1;
try {
  await createDb(c, db);
  k = connect(c, db);
  await k.raw('create table sites (id int auto_increment primary key, code varchar(64), locale varchar(16))');
  await k('sites').insert(SITES.map(([code, locale]) => ({ code, locale })));
  const meta = {};
  for (const [uid, table] of Object.entries(TABLE_OF)) {
    await k.raw('create table ?? (id int auto_increment primary key, document_id varchar(64), locale varchar(16), published_at datetime null, site varchar(255) null)', [table]);
    await k.raw('create table ?? (id int auto_increment primary key, t_id int, site_id int, site_ord double, unique key (t_id, site_id))', [`${table}_sites_lnk`]);
    meta[uid] = { tableName: table, attributes: { sites: { joinTable: { name: `${table}_sites_lnk`, joinColumn: { name: 't_id' }, inverseJoinColumn: { name: 'site_id' }, orderColumnName: 'site_ord' } } } };
    for (const [document_id, locale, pub, site, link] of SEED) {
      const [id] = await k(table).insert({ document_id, locale, published_at: pub ? new Date() : null, site });
      if (link) await k(`${table}_sites_lnk`).insert({ t_id: id, site_id: siteId(link, locale), site_ord: 1 });
    }
  }
  const strapi = { db: { connection: k, metadata: { get: (uid) => meta[uid] } }, log: { info() {}, warn() {} } };
  const before = {}, linksBefore = {};
  for (const table of Object.values(TABLE_OF)) {
    before[table] = await k(table).select('id', 'site').orderBy('id');
    linksBefore[table] = await k(`${table}_sites_lnk`).select('t_id', 'site_id', 'site_ord');
  }
  const withSite = before.blogs.filter((r) => r.site !== null).length;
  console.log(`seed: ${Object.keys(TABLE_OF).length} tables x ${SEED.length} rows (${withSite} with a site value, ${linksBefore.blogs.length} existing links per table)`);

  // 1. migration (runs before the schema sync in Strapi)
  const warn = console.warn; console.warn = () => {};
  await up(k);
  const snap = async () => JSON.stringify(await Promise.all(Object.values(TABLE_OF).map((tb) => k(`bak_f14_site_${tb}`).select().orderBy('row_id'))));
  const bak1 = await snap();
  await up(k);
  console.warn = warn;
  t.check('migration run 2 is a no-op (backup tables identical)', bak1 === await snap());
  const summary = [];
  let bakOk = true, lnkOk = true, rowsOk = true;
  for (const table of Object.values(TABLE_OF)) {
    const n = Number((await k(`bak_f14_site_${table}`).count({ c: '*' }))[0].c);
    bakOk &&= n === withSite;
    const bak = await k(`bak_f14_site_${table}`).select();
    rowsOk &&= bak.length === before[table].filter((r) => r.site !== null).length
      && before[table].filter((r) => r.site !== null).every((r) => bak.some((b) => b.row_id === r.id && b.site === r.site));
    summary.push(`${table}: rows=${before[table].length} backup=${n}`);
  }
  t.check('per table: backup count = rows with a site value (draft, published, ar, en; NULL not backed up)', bakOk, `${withSite} of ${SEED.length} per table`);
  t.check('backup rows carry the original (row_id, site)', rowsOk);

  // 2. the schema sync drops `site`, then the bootstrap restore runs
  for (const table of Object.values(TABLE_OF)) await k.schema.alterTable(table, (x) => x.dropColumn('site'));
  const r1 = await restoreSiteLinks(strapi, Object.keys(TABLE_OF));
  const norm = (a) => JSON.stringify(a.map((x) => [x.t_id, x.site_id, Number(x.site_ord)]).sort());
  for (const table of Object.values(TABLE_OF)) {
    const exp = new Map(linksBefore[table].map((l) => [`${l.t_id}|${l.site_id}`, [l.t_id, l.site_id, Number(l.site_ord)]]));
    const rows = await k(table).select('id', 'document_id', 'locale', 'published_at');
    for (const r of rows) {
      const spec = before[table].find((b) => b.id === r.id).site;
      for (const [code, ord] of { motmaina: [['motmaina', 1]], dr_tariq: [['dr_tariq', 1]], both: [['motmaina', 1], ['dr_tariq', 2]] }[spec] ?? []) {
        const key = `${r.id}|${siteId(code, r.locale)}`;
        if (!exp.has(key)) exp.set(key, [r.id, siteId(code, r.locale), ord]);
      }
    }
    const got = await k(`${table}_sites_lnk`).select('t_id', 'site_id', 'site_ord');
    lnkOk &&= norm(got) === JSON.stringify([...exp.values()].sort());
    summary[Object.values(TABLE_OF).indexOf(table)] += ` links_before=${linksBefore[table].length} links_after=${got.length} inserted=${r1[table].inserted}`;
  }
  t.check('per table: link set = expected (existing kept, no duplicates; motmaina 1, dr_tariq 1, both -> motmaina 1 + dr_tariq 2; same locale; NULL/unknown unlinked)', lnkOk);
  const nBlog = (await k('blogs_sites_lnk').count({ c: '*' }))[0].c;
  const r2 = await restoreSiteLinks(strapi, Object.keys(TABLE_OF));
  t.check('restore run 2 inserts nothing and changes no link count', Object.values(r2).every((x) => x.inserted === 0) && Number((await k('blogs_sites_lnk').count({ c: '*' }))[0].c) === Number(nBlog));

  // 3. rollback: the documented update from the bak_f14_site_* tables reproduces the original column
  let rbOk = true;
  for (const table of Object.values(TABLE_OF)) {
    await k.schema.alterTable(table, (x) => x.string('site', 255).nullable());
    await k.raw('update ?? x join ?? b on b.row_id = x.id set x.site = b.site', [table, `bak_f14_site_${table}`]);
    rbOk &&= JSON.stringify(await k(table).select('id', 'site').orderBy('id')) === JSON.stringify(before[table]);
  }
  t.check('rollback: column site restored from bak_f14_site_* equals the original values (incl. both, NULL, unknown)', rbOk);
  console.log('\n' + summary.join('\n'));
  failed = t.summary('site-to-sites migration proof');
} catch (e) {
  console.error(e);
} finally {
  if (k) await k.destroy();
  await dropDb(c, db);
}
process.exit(failed ? 1 : 0);
