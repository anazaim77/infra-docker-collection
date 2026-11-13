import type { Core, UID } from '@strapi/strapi';
import { registerAutoFields } from './utils/auto-fields';
import { ensureMediaFolders, registerMediaPrefixes } from './utils/media-folders';
import { registerInviteMail } from './utils/invite-mail';
import { showVisibilityColumn, syncVisibility } from './utils/publish-rules';
import { registerStatusSortFix } from './utils/status-sort';
import { ensureUploadDefaults } from './utils/upload-settings';
import { ensureSites } from './utils/sites';
import { applyAuthorLayout, applyLabels, applyLeadingRows, applyTrailingRows, updateConf } from './utils/cm-config';
import { registerSingleRelation, relationRowsAfter } from './utils/single-relation';
import { registerSiteSync, SITE_TYPES } from './utils/site-sync';
import { registerSeoFill } from './utils/seo-fill';
import { closePublicRole, dropDefaultTokens, ensureRoles } from './utils/roles';

const LOCALES = [
  { code: 'ar', name: 'Arabic (ar)' },
  { code: 'en', name: 'English (en)' },
];

// Locales live in the DB: make sure ar (default) and en exist. Idempotent.
async function ensureLocales(strapi: Core.Strapi) {
  const svc = strapi.plugin('i18n').service('locales');
  for (const l of LOCALES) {
    if (!(await svc.findByCode(l.code))) await svc.create(l);
  }
  const def = await svc.getDefaultLocale();
  if (def !== 'ar') await svc.setDefaultLocale({ code: 'ar' });
}

// Legacy ids and public_id stay in the REST response but are hidden in the edit view. The layout lives in the DB
// (content-manager configuration), so set visible:false here. Idempotent: only writes when a field is still visible.
const HIDDEN_FIELDS: Record<string, string[]> = {
  'api::blog.blog': ['author', 'public_id', 'legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::news-item.news-item': ['author', 'public_id', 'legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::blog-category.blog-category': ['legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::news-category.news-category': ['legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::consultation-library.consultation-library': ['author', 'public_id', 'legacy_motmaina_id'],
  'api::consultation-library-category.consultation-library-category': ['legacy_motmaina_id'],
  'api::page.page': ['public_id', 'legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::banner.banner': ['legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::album.album': ['legacy_dr_tariq_id', 'legacy_motmaina_id'],
  'api::achievement.achievement': ['legacy_dr_tariq_id', 'legacy_motmaina_id'],
  // dr_tariq-only legacy tables: no motmaina id
  'api::video-program.video-program': ['author', 'public_id', 'legacy_dr_tariq_id'],
  'api::video-category.video-category': ['legacy_dr_tariq_id'],
  'api::video-episode.video-episode': ['legacy_dr_tariq_id'],
  'api::book.book': ['legacy_dr_tariq_id'],
  'api::publisher.publisher': ['legacy_dr_tariq_id'],
};

// Same for component fields (components have their own content-manager configuration).
const HIDDEN_COMPONENT_FIELDS: Record<string, string[]> = {
  'shared.section': ['legacy_id'], // = custome_pages.id; backend maps section.legacy_id ?? section.id
};

async function hideLegacyFields(strapi: Core.Strapi) {
  const cm = strapi.plugin('content-manager');
  const groups: [any, Record<string, string[]>][] = [
    [cm.service('content-types'), HIDDEN_FIELDS],
    [cm.service('components'), HIDDEN_COMPONENT_FIELDS],
  ];
  for (const [svc, map] of groups) await hideIn(strapi, svc, map);
}

async function hideIn(strapi: Core.Strapi, svc: any, map: Record<string, string[]>) {
  for (const [uid, fields] of Object.entries(map)) {
    const ct = uid.includes('::') ? strapi.contentType(uid as any) : strapi.components[uid as UID.Component];
    const conf = await svc.findConfiguration(ct);
    if (!fields.some((f) => conf.metadatas[f]?.edit?.visible !== false)) continue;
    for (const f of fields) conf.metadatas[f].edit.visible = false;
    const { settings, metadatas, layouts } = conf;
    await svc.updateConfiguration(ct, { settings, metadatas, layouts });
  }
}

// Edit-view hints (content-manager metadata lives in the DB, like the hidden fields above). Idempotent: writes only when different.
const FIELD_HINTS: Record<string, Record<string, { description: string; placeholder: string }>> = {
  'api::achievement.achievement': {
    period: { description: 'Year or period, free text. Examples: 1998 or 1991 - 1996', placeholder: '1991 - 1996' },
  },
  'api::site.site': {
    knows_about: { description: 'Topics the organization is known for, one per line', placeholder: 'Cognitive behavioral therapy' },
  },
};

// LP-54: `site` is an internal legacy field (hidden in the admin, see setSiteFields).
const SITE_HINT = { description: 'Internal, derived from Sites (legacy, removed in the cleanup task).', placeholder: '' };

async function setFieldHints(strapi: Core.Strapi) {
  for (const [uid, ct] of Object.entries(strapi.contentTypes)) {
    if (uid.startsWith('api::') && ct.attributes?.site?.type === 'enumeration') (FIELD_HINTS[uid] ??= {}).site = SITE_HINT;
  }
  const svc = strapi.plugin('content-manager').service('content-types');
  for (const [uid, fields] of Object.entries(FIELD_HINTS)) {
    const ct = strapi.contentType(uid as any);
    const conf = await svc.findConfiguration(ct);
    const todo = Object.entries(fields).filter(([f, h]) => (['description', 'placeholder'] as const).some((k) => conf.metadatas[f]?.edit?.[k] !== h[k]));
    if (!todo.length) continue;
    for (const [f, h] of todo) Object.assign(conf.metadatas[f].edit, h);
    const { settings, metadatas, layouts } = conf;
    await svc.updateConfiguration(ct, { settings, metadatas, layouts });
  }
}

// LP-54 (cms F14): the relation `sites` is what editors set; the enumeration is shown read-only as "Primary site" (the list filter still uses it).
async function setSiteFields(strapi: Core.Strapi) {
  for (const uid of SITE_TYPES) {
    await updateConf(strapi, uid, (c) => {
      const e = c.metadatas.site?.edit;
      const s = c.metadatas.sites?.edit;
      let changed = applyLabels(c, { site: 'Primary site', sites: 'Sites' });
      if (e && e.editable !== false) { e.editable = false; changed = true; }
      // follow-up: `site` is an internal/legacy field (not shown in the UI): hidden in the edit view, its list column replaced by the Sites names
      if (e && e.visible !== false) { e.visible = false; changed = true; }
      const l = c.metadatas.sites?.list;
      if (l && (l.mainField !== 'name' || l.label !== 'Sites' || l.sortable !== false || l.searchable !== false)) { Object.assign(l, { mainField: 'name', label: 'Sites', sortable: false, searchable: false }); changed = true; }
      const cols: string[] = c.layouts.list;
      if (cols.includes('site') || !cols.includes('sites')) { c.layouts.list = (cols.includes('site') ? cols.map((x) => (x === 'site' ? 'sites' : x)) : [...cols, 'sites']).filter((x, i, a) => a.indexOf(x) === i); changed = true; }
      if (s && s.description !== SITES_HINT) { s.description = SITES_HINT; changed = true; }
      return changed;
    });
  }
}
const SITES_HINT = 'Websites that show this entry. At least one.';

// Admin labels (content-manager metadata). Blog and News forms must stay identical.
const POST_LABELS = { author_ref: 'Author', reviewers: 'Reviewers', medical_reference: 'Medical reference', references: 'References', focus_keyword: 'Focus keyword', search_intent: 'Search intent' };
const FIELD_LABELS: Record<string, Record<string, string>> = {
  'api::blog.blog': POST_LABELS,
  'api::news-item.news-item': POST_LABELS,
  'api::consultation-library.consultation-library': { author_ref: 'Author' },
  'api::video-program.video-program': { author_ref: 'Author' },
};

async function setFieldLabels(strapi: Core.Strapi) {
  for (const [uid, labels] of Object.entries(FIELD_LABELS)) await updateConf(strapi, uid, (c) => applyLabels(c, labels));
}

// Category forms: row 1 name + slug, row 2 sort order (schema order would show slug first and name near the end).
const CATEGORY_ROWS = [[{ name: 'name', size: 6 }, { name: 'slug', size: 6 }], [{ name: 'sort_order', size: 4 }]];
const LEADING_ROWS: Record<string, typeof CATEGORY_ROWS> = {
  'api::blog-category.blog-category': CATEGORY_ROWS,
  'api::news-category.news-category': CATEGORY_ROWS,
};

async function setLeadingRows(strapi: Core.Strapi) {
  for (const [uid, rows] of Object.entries(LEADING_ROWS)) await updateConf(strapi, uid, (c) => applyLeadingRows(c, rows));
}

// Blog and News: the SEO block (SEO plugin component, localized) is the last row of the edit form, identical on both.
const SEO_ROW = [[{ name: 'seo', size: 12 }]];
async function setSeoLayout(strapi: Core.Strapi) {
  for (const uid of ['api::blog.blog', 'api::news-item.news-item']) await updateConf(strapi, uid, (c) => applyTrailingRows(c, SEO_ROW));
}

// Author picker (cms F10): the relation replaces the hidden string in the layout; reviewers on Blog and News only, identical on both.
const AUTHOR_LAYOUT: Record<string, boolean> = {
  'api::blog.blog': true,
  'api::news-item.news-item': true,
  'api::consultation-library.consultation-library': false,
  'api::video-program.video-program': false,
};
async function setAuthorLayout(strapi: Core.Strapi) {
  for (const [uid, reviewers] of Object.entries(AUTHOR_LAYOUT)) await updateConf(strapi, uid, (c) => applyAuthorLayout(c, reviewers));
}

export default {
  register({ strapi }: { strapi: Core.Strapi }) {
    registerAutoFields(strapi);
    registerSingleRelation(strapi);
    registerSiteSync(strapi, relationRowsAfter);
    registerSeoFill(strapi);
    registerInviteMail(strapi);
  },

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    registerStatusSortFix(strapi);
    registerMediaPrefixes(strapi);
    await ensureMediaFolders(strapi);
    await ensureUploadDefaults(strapi);
    await ensureLocales(strapi);
    await ensureSites(strapi);
    await hideLegacyFields(strapi);
    await setFieldHints(strapi);
    await setFieldLabels(strapi);
    await setSiteFields(strapi);
    await setLeadingRows(strapi);
    await setAuthorLayout(strapi);
    await setSeoLayout(strapi);
    await showVisibilityColumn(strapi);
    await syncVisibility(strapi); // backfill rows that predate `visibility`
    await ensureRoles(strapi);
    await closePublicRole(strapi);
    await dropDefaultTokens(strapi);
  },
};
