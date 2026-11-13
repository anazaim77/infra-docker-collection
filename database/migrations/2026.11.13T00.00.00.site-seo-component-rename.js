'use strict';

// cms F9 (LP-47): the community SEO plugin hard-codes the component uid `shared.seo` (server: strapi.components['shared.seo'],
// own component schema). Site's old `shared.seo` (meta_title, meta_description, keywords) becomes `shared.site-seo` and the uid
// `shared.seo` is taken by the blog/news SEO component. User migrations run BEFORE the schema sync, so the data has to move here:
// rename the component table (rows and ids stay, so the links keep working), repoint the Site links and the content-manager
// configuration key (MySQL DDL cannot be rolled back, so no transaction; every step is safe to run again after a crash). The sync then creates a fresh `components_shared_seos` for the new component.
// Idempotent: runs only while the old table still has the old Site shape (`meta_title` but no `meta_robots`) and the new table does not exist
// (fresh DB and already migrated DBs are untouched).
const OLD = 'components_shared_seos';
const NEW = 'components_shared_site_seos';
const CONF = 'plugin_content_manager_configuration_components::';

async function up(knex) {
  if (!(await knex.schema.hasTable(OLD)) || (await knex.schema.hasTable(NEW))) return;
  // the new `shared.seo` table also has `meta_title`; only the old Site shape lacks `meta_robots`
  if (!(await knex.schema.hasColumn(OLD, 'meta_title')) || (await knex.schema.hasColumn(OLD, 'meta_robots'))) return;
  await knex.schema.renameTable(OLD, NEW);
  if (await knex.schema.hasTable('sites_cmps')) {
    await knex('sites_cmps').where({ component_type: 'shared.seo' }).update({ component_type: 'shared.site-seo' });
  }
  if (await knex.schema.hasTable('strapi_core_store_settings')) {
    const to = CONF + 'shared.site-seo';
    if (!(await knex('strapi_core_store_settings').where({ key: to }).first())) {
      await knex('strapi_core_store_settings').where({ key: CONF + 'shared.seo' }).update({ key: to });
    }
  }
}

module.exports = { up, async down() {} };
