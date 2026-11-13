// cms F9 proof: database/migrations/2026.11.13T00.00.00.site-seo-component-rename.js keeps the Site SEO rows (before/after) on a THROWAWAY MySQL.
// Run: ALLOW_THROWAWAY_DB=1 F9_DB_PASSWORD=... [F9_DB_HOST=127.0.0.1 F9_DB_PORT=3399 F9_DB_USER=root] npm run verify:site-seo-migration
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { guard, connect, createDb, dropDb, dbName, recorder } from './throwaway-db.mjs';

const require = createRequire(import.meta.url);
const { up } = require(fileURLToPath(new URL('../../database/migrations/2026.11.13T00.00.00.site-seo-component-rename.js', import.meta.url)));
const CONF = 'plugin_content_manager_configuration_components::';
const BAK = ['bak_f9_components_shared_seos', 'bak_f9_sites_cmps', 'bak_f9_core_store_settings'];

// the OLD Site shape: component shared.seo (meta_title, meta_description, keywords) linked from sites through sites_cmps
const SITES = [
  { id: 1, ar: ['عنوان الموقع', 'وصف الموقع الطويل', 'كلمة، أخرى'], en: ['Site title', 'Site description', 'one, two'] },
  { id: 2, ar: ['دكتور طارق', 'وصف', null], en: null },
];

async function seedOld(k) {
  await k.raw('CREATE TABLE components_shared_seos (id int unsigned AUTO_INCREMENT PRIMARY KEY, meta_title varchar(255), meta_description longtext, keywords varchar(255))');
  await k.raw('CREATE TABLE sites_cmps (id int unsigned AUTO_INCREMENT PRIMARY KEY, entity_id int unsigned, cmp_id int unsigned, component_type varchar(255), field varchar(255), `order` double)');
  await k.raw('CREATE TABLE strapi_core_store_settings (id int unsigned AUTO_INCREMENT PRIMARY KEY, `key` varchar(255), value longtext, type varchar(255), environment varchar(255), tag varchar(255))');
  for (const s of SITES) {
    for (const loc of ['ar', 'en']) {
      if (!s[loc]) continue;
      const [id] = await k('components_shared_seos').insert({ meta_title: s[loc][0], meta_description: s[loc][1], keywords: s[loc][2] });
      await k('sites_cmps').insert({ entity_id: s.id * 10 + (loc === 'ar' ? 1 : 2), cmp_id: id, component_type: 'shared.seo', field: 'seo', order: 1 });
    }
  }
  // unrelated rows that must stay untouched
  await k('sites_cmps').insert({ entity_id: 11, cmp_id: 1, component_type: 'shared.social-link', field: 'social_links', order: 1 });
  await k('strapi_core_store_settings').insert([
    { key: CONF + 'shared.seo', value: '{"settings":{"mainField":"meta_title"}}', type: 'object' },
    { key: CONF + 'shared.social-link', value: '{"x":1}', type: 'object' },
  ]);
}

const snapshot = async (k, table) => JSON.stringify(await k(table).select().orderBy('id'));
const count = async (k, t) => Number((await k(t).count({ c: '*' }))[0].c);
const exists = (k, t) => k.schema.hasTable(t);

const c = guard();
const t = recorder();
const oldDb = dbName('old');
const freshDb = dbName('fresh');
await createDb(c, oldDb);
await createDb(c, freshDb);
const k = connect(c, oldDb);
const kf = connect(c, freshDb);
try {
  await seedOld(k);
  const seoBefore = await snapshot(k, 'components_shared_seos');
  const linksBefore = await snapshot(k, 'sites_cmps');
  const siteLinksBefore = await count(k, 'sites_cmps'); // all rows
  const nSeo = await count(k, 'components_shared_seos');
  console.log(`BEFORE: components_shared_seos=${nSeo} sites_cmps=${siteLinksBefore} (shared.seo links=${await k('sites_cmps').where({ component_type: 'shared.seo' }).count({ c: '*' }).then((r) => r[0].c)})`);

  await up(k);

  const newRows = await snapshot(k, 'components_shared_site_seos');
  t.check('Site SEO rows (all values, both locales) are in components_shared_site_seos, identical to before', newRows === seoBefore, `${nSeo} rows`);
  t.check('old table name is gone (free for the new shared.seo)', !(await exists(k, 'components_shared_seos')));
  const links = await k('sites_cmps').orderBy('id');
  const lb = JSON.parse(linksBefore);
  t.check('every shared.seo link now points to shared.site-seo (same ids, entities, order)', links.length === lb.length && links.every((l, i) => l.id === lb[i].id && l.cmp_id === lb[i].cmp_id && l.entity_id === lb[i].entity_id && l.component_type === (lb[i].component_type === 'shared.seo' ? 'shared.site-seo' : lb[i].component_type)));
  t.check('no link left on shared.seo; unrelated link untouched', (await count(k, 'sites_cmps')) === lb.length && !links.some((l) => l.component_type === 'shared.seo') && links.some((l) => l.component_type === 'shared.social-link'));
  const keys = (await k('strapi_core_store_settings').select('key').orderBy('id')).map((r) => r.key);
  t.check('content-manager config key repointed; unrelated key untouched', keys.includes(CONF + 'shared.site-seo') && !keys.includes(CONF + 'shared.seo') && keys.includes(CONF + 'shared.social-link'));
  const val = (await k('strapi_core_store_settings').where({ key: CONF + 'shared.site-seo' }).first()).value;
  t.check('content-manager config value unchanged', val === '{"settings":{"mainField":"meta_title"}}');
  t.check('backup tables exist', (await Promise.all(BAK.map((b) => exists(k, b)))).every(Boolean), BAK.join(', '));
  t.check('backup of the SEO table has the original rows', (await snapshot(k, 'bak_f9_components_shared_seos')) === seoBefore);
  t.check('backup of the links has only the original shared.seo link rows', (await count(k, 'bak_f9_sites_cmps')) === nSeo && (await k('bak_f9_sites_cmps').where({ component_type: 'shared.seo' }).count({ c: '*' }).then((r) => Number(r[0].c))) === nSeo);
  t.check('backup of the core-store row has the original key and value', (await k('bak_f9_core_store_settings').select('key', 'value')).length === 1 && (await k('bak_f9_core_store_settings').first()).key === CONF + 'shared.seo');

  // second run: nothing changes (tables, links, config, backups)
  const state = async () => JSON.stringify([await snapshot(k, 'components_shared_site_seos'), await snapshot(k, 'sites_cmps'), await snapshot(k, 'strapi_core_store_settings'), ...(await Promise.all(BAK.map((b) => snapshot(k, b))))]);
  const s1 = await state();
  await up(k);
  t.check('second run is a no-op (data, links, config and backups identical)', s1 === (await state()));

  // a crash after the backup and the repoint but before the rename: simulate by restoring the old table name and re-running
  await k.raw('RENAME TABLE components_shared_site_seos TO components_shared_seos');
  await k('sites_cmps').where({ component_type: 'shared.site-seo' }).update({ component_type: 'shared.seo' });
  await k('strapi_core_store_settings').where({ key: CONF + 'shared.site-seo' }).update({ key: CONF + 'shared.seo' });
  await k('components_shared_seos').where({ id: 1 }).update({ meta_title: 'edited after backup' });
  await up(k);
  t.check('re-run from the old state migrates again and keeps the FIRST backup (not overwritten)', (await snapshot(k, 'bak_f9_components_shared_seos')) === seoBefore && (await k('components_shared_site_seos').where({ id: 1 }).first()).meta_title === 'edited after backup');

  // the new shared.seo table (has meta_robots) must never be touched
  await k.raw('DROP TABLE components_shared_site_seos');
  await k.raw('CREATE TABLE components_shared_seos (id int unsigned AUTO_INCREMENT PRIMARY KEY, meta_title varchar(255), meta_robots varchar(255))');
  await k('components_shared_seos').insert({ meta_title: 'blog seo' });
  await up(k);
  t.check('new-shape shared.seo table is left alone', (await exists(k, 'components_shared_seos')) && !(await exists(k, 'components_shared_site_seos')) && (await count(k, 'components_shared_seos')) === 1);

  // fresh empty DB
  await up(kf);
  const tables = (await kf.raw('SHOW TABLES'))[0];
  t.check('fresh empty database: no-op (no table created)', tables.length === 0, `${tables.length} tables before, 0 after`);
  console.log(`AFTER:  site_seo rows=${nSeo} backups=${BAK.length} (original rows kept)`);
} catch (e) {
  t.check('script ran without an exception', false, e.stack || e.message);
} finally {
  await k.destroy();
  await kf.destroy();
  await dropDb(c, oldDb);
  await dropDb(c, freshDb);
}
process.exit(t.summary('verify-site-seo-migration') ? 1 : 0);
