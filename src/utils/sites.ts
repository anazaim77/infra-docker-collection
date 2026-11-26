import type { Core } from '@strapi/strapi';

export const SITES = [
  { code: 'dr_tariq', name: 'Dr. Tariq' },
  { code: 'motmaina', name: 'Motmaina' },
  { code: 'motmaina_business', name: 'Motmaina Business' },
];

// One entry per consumer site; existing entries (and editor changes) are left alone.
export async function ensureSites(strapi: Core.Strapi) {
  const docs = strapi.documents('api::site.site' as any); // ponytail: generated types absent
  for (const s of SITES) {
    const found = await docs.findFirst({ filters: { code: s.code } });
    const doc = found ?? (await docs.create({ data: s, locale: 'ar' }));
    // The Document Service resolves a relation target in the locale of the row being written (even for `localized: false`
    // relations), so an `en` row can only link a site that has an `en` row too (cms M3.15). Both rows share code / name.
    if (!(await docs.findFirst({ locale: 'en', filters: { documentId: doc.documentId } }))) {
      await docs.update({ documentId: doc.documentId, locale: 'en', data: s as any });
    }
  }
}
