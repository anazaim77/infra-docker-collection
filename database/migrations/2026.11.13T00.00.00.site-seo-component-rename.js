'use strict';

// cms F9 (LP-47): the community SEO plugin hard-codes the component uid `shared.seo` (server: strapi.components['shared.seo'],
// own component schema). Site's old `shared.seo` (meta_title, meta_description, keywords) becomes `shared.site-seo` and the uid
// `shared.seo` is taken by the blog/news SEO component. User migrations run BEFORE the schema sync, so the data has to move here
// (SKILLS section 7 exception for schema migrations: raw Knex allowed, with the conditions below).
//
// Steps (MySQL DDL cannot be rolled back, so no transaction; the rename is LAST, so a crash before it is simply re-run):
//   1. BACKUP (new tables, created only if missing, never overwritten):
//        bak_f9_components_shared_seos   = full copy of the old Site SEO table
//        bak_f9_sites_cmps               = the Site link rows that will be repointed
//        bak_f9_core_store_settings      = the content-manager configuration row of the component
//   2. repoint the Site links (sites_cmps.component_type) and the content-manager configuration key
//   3. rename the component table (rows and ids stay, so the links keep working)
// The sync then creates a fresh `components_shared_seos` for the new component.
// Idempotent: runs only while the old table still has the old Site shape (`meta_title` but no `meta_robots`) and the new table does
// not exist (fresh DB and already migrated DBs are untouched). Proof: scripts/verify-site-seo-migration.mjs (README).
//
// ROLLBACK (stop CMS, deploy the previous image, then run in MySQL; the previous image expects the old names):
//   DROP TABLE IF EXISTS components_shared_seos_cmps;           -- fresh tables of the NEW shared.seo, only if they exist
//   DROP TABLE IF EXISTS components_shared_seos;
//   RENAME TABLE components_shared_site_seos TO components_shared_seos;   -- or, if lost: CREATE TABLE components_shared_seos LIKE
//                                                                         --   components_shared_site_seos; INSERT INTO ... SELECT * FROM bak_f9_components_shared_seos;
//   UPDATE sites_cmps SET component_type = 'shared.seo' WHERE id IN (SELECT id FROM bak_f9_sites_cmps);
//   UPDATE strapi_core_store_settings SET `key` = 'plugin_content_manager_configuration_components::shared.seo'
//     WHERE `key` = 'plugin_content_manager_configuration_components::shared.site-seo';   -- or restore it from bak_f9_core_store_settings
// The bak_f9_* tables may be dropped once the release is accepted.
const OLD = 'components_shared_seos';
const NEW = 'components_shared_site_seos';
const CONF = 'plugin_content_manager_configuration_components::';

async function up(knex) {
  if (!(await knex.schema.hasTable(OLD)) || (await knex.schema.hasTable(NEW))) return;
  // the new `shared.seo` table also has `meta_title`; only the old Site shape lacks `meta_robots`
  if (!(await knex.schema.hasColumn(OLD, 'meta_title')) || (await knex.schema.hasColumn(OLD, 'meta_robots'))) return;
  const hasLinks = await knex.schema.hasTable('sites_cmps');
  const hasStore = await knex.schema.hasTable('strapi_core_store_settings');
  const to = CONF + 'shared.site-seo';
  // 1. backups: CREATE TABLE IF NOT EXISTS ... SELECT keeps an existing backup (first run = the original data)
  await knex.raw('CREATE TABLE IF NOT EXISTS ?? AS SELECT * FROM ??', ['bak_f9_components_shared_seos', OLD]);
  if (hasLinks) {
    await knex.raw('CREATE TABLE IF NOT EXISTS ?? AS SELECT * FROM ?? WHERE component_type = ?', ['bak_f9_sites_cmps', 'sites_cmps', 'shared.seo']);
  }
  if (hasStore) {
    await knex.raw('CREATE TABLE IF NOT EXISTS ?? AS SELECT * FROM ?? WHERE `key` = ?', ['bak_f9_core_store_settings', 'strapi_core_store_settings', CONF + 'shared.seo']);
  }
  // 2. repoint
  if (hasLinks) await knex('sites_cmps').where({ component_type: 'shared.seo' }).update({ component_type: 'shared.site-seo' });
  if (hasStore && !(await knex('strapi_core_store_settings').where({ key: to }).first())) {
    await knex('strapi_core_store_settings').where({ key: CONF + 'shared.seo' }).update({ key: to });
  }
  // 3. rename last
  await knex.schema.renameTable(OLD, NEW);
}

module.exports = { up, async down() {} };
