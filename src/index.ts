import type { Core } from '@strapi/strapi';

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

export default {
  register() {},

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    await ensureLocales(strapi);
    await ensureSites(strapi);
  },
};
