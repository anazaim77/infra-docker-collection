import type { Core } from '@strapi/strapi';
import { registerAutoFields } from './utils/auto-fields';
import { closePublicRole, dropDefaultTokens, ensureRoles } from './utils/roles';

const LOCALES = [
  { code: 'ar', name: 'Arabic (ar)' },
  { code: 'en', name: 'English (en)' },
];

const SITES = [
  { code: 'dr_tariq', name: 'Dr. Tariq' },
  { code: 'motmaina', name: 'Motmaina' },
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

// One entry per consumer site; existing entries (and editor changes) are left alone.
async function ensureSites(strapi: Core.Strapi) {
  const docs = strapi.documents('api::site.site' as any); // ponytail: generated types absent
  for (const s of SITES) {
    const found = await docs.findFirst({ filters: { code: s.code } });
    if (!found) await docs.create({ data: s, locale: 'ar' });
  }
}

// Legacy ids and publicId stay in the REST response but are hidden in the edit view. The layout lives in the DB
// (content-manager configuration), so set visible:false here. Idempotent: only writes when a field is still visible.
const HIDDEN_FIELDS: Record<string, string[]> = {
  'api::blog-post.blog-post': ['publicId', 'legacyDrTariqId', 'legacyMotmainaId'],
  'api::news-item.news-item': ['publicId', 'legacyDrTariqId', 'legacyMotmainaId'],
  'api::blog-category.blog-category': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::news-category.news-category': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::library-program.library-program': ['publicId', 'legacyDrTariqId', 'legacyMotmainaId'],
  'api::library-category.library-category': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::page.page': ['publicId', 'legacyDrTariqId', 'legacyMotmainaId'],
  'api::banner.banner': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::album.album': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::achievement.achievement': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::about.about': ['legacyDrTariqId', 'legacyMotmainaId'],
  'api::ui-string.ui-string': ['legacyDrTariqId', 'legacyMotmainaId'],
  // dr_tariq-only legacy tables: no motmaina id
  'api::library-episode.library-episode': ['legacyDrTariqId'],
  'api::book.book': ['legacyDrTariqId'],
  'api::bookstore.bookstore': ['legacyDrTariqId'],
};

// Same for component fields (components have their own content-manager configuration).
const HIDDEN_COMPONENT_FIELDS: Record<string, string[]> = {
  'shared.section': ['legacyId'], // = custome_pages.id; backend maps section.legacyId ?? section.id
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
    const ct = uid.includes('::') ? strapi.contentType(uid as any) : strapi.components[uid as any];
    const conf = await svc.findConfiguration(ct);
    if (!fields.some((f) => conf.metadatas[f]?.edit?.visible !== false)) continue;
    for (const f of fields) conf.metadatas[f].edit.visible = false;
    const { settings, metadatas, layouts } = conf;
    await svc.updateConfiguration(ct, { settings, metadatas, layouts });
  }
}

export default {
  register({ strapi }: { strapi: Core.Strapi }) {
    registerAutoFields(strapi);
  },

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    await ensureLocales(strapi);
    await ensureSites(strapi);
    await hideLegacyFields(strapi);
    await ensureRoles(strapi);
    await closePublicRole(strapi);
    await dropDefaultTokens(strapi);
  },
};
