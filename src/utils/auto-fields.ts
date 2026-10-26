import type { Core } from '@strapi/strapi';
import { slugify, uniqueSlug } from './slug';

const empty = (v: unknown) => v === undefined || v === null || v === '';

// Document Service middleware: fills an empty `slug` (types having a slug attribute) and an empty `public_id`
// (types having a public_id attribute) when a document or a new locale row of it is created. Explicit values win.
export function registerAutoFields(strapi: Core.Strapi) {
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    const { uid, action, params } = ctx;
    if (!uid.startsWith('api::') || (action !== 'create' && action !== 'update')) return next();
    const attrs = (strapi.contentType(uid) as any).attributes;
    const wantSlug = !!attrs.slug;
    const wantId = !!attrs.public_id;
    if (!wantSlug && !wantId) return next();

    const db = strapi.db.query(uid);
    const locale: string =
      params.locale ?? (await strapi.plugin('i18n').service('locales').getDefaultLocale());
    params.data = params.data ?? {};
    const data = params.data;

    // update only matters when it creates a new locale row of an existing document
    if (action === 'update') {
      if (!params.documentId || (await db.findOne({ where: { documentId: params.documentId, locale } }))) return next();
    }

    if (wantSlug && empty(data.slug)) {
      const title = String(data[attrs.title ? 'title' : 'name'] ?? '');
      // ponytail: empty title -> startsWith '' loads every slug of the locale; fine for editor-created entries
      const base = slugify(title);
      // drafts and published rows both live in the table, so this covers drafts
      const rows = await db.findMany({ where: { locale, slug: { $startsWith: base } }, select: ['slug'] });
      data.slug = uniqueSlug(title, new Set(rows.map((r: any) => r.slug)));
    }

    if (wantId && empty(data.public_id)) {
      const assign = async () => {
        // a second locale of an existing document reuses its public_id
        const sibling = action === 'update'
          ? await db.findOne({ where: { documentId: params.documentId, public_id: { $notNull: true } } })
          : null;
        if (sibling) return sibling.public_id;
        const [max] = await db.findMany({ where: { public_id: { $notNull: true } }, orderBy: { public_id: 'desc' }, limit: 1, select: ['public_id'] });
        return (max?.public_id ?? 0) + 1;
      };
      data.public_id = await assign();
      try {
        return await next();
      } catch (e: any) {
        // ponytail: one retry on a unique clash from a concurrent create; a third racer would still fail (editor retries)
        if (!/public_id|unique/i.test(`${e?.message} ${JSON.stringify(e?.details ?? '')}`)) throw e;
        data.public_id = await assign();
        return next();
      }
    }
    return next();
  });
}
