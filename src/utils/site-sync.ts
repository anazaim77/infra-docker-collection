import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';

// cms F14 (LP-54): `sites` (many-to-many to Site) is the source of truth, the enumeration `site` is the "Primary site" kept in step for the
// admin list filter and the transitional backend fallback: one site -> its code, two or more -> `both` (valid while there are two sites).
// A write that sets only `sites` fills `site`; one that sets only `site` fills `sites` when it is empty (otherwise `sites` wins and the `site` value is dropped).
export const SITE_TYPES = [
  'api::achievement.achievement', 'api::album.album', 'api::banner.banner', 'api::blog-category.blog-category', 'api::blog.blog', 'api::book.book',
  'api::consultation-library-category.consultation-library-category', 'api::consultation-library.consultation-library', 'api::news-category.news-category',
  'api::news-item.news-item', 'api::page.page', 'api::publisher.publisher', 'api::video-category.video-category', 'api::video-episode.video-episode',
  'api::video-program.video-program',
];

/** Enumeration value for a set of site codes; undefined for none. */
export const siteFromCodes = (codes: string[]): string | undefined => {
  const u = [...new Set(codes)];
  return u.length === 0 ? undefined : u.length === 1 ? u[0] : 'both';
};
/** Codes behind an enumeration value. */
export const codesFromSite = (site: string | null | undefined, all: string[]): string[] => (site === 'both' ? all : site && all.includes(site) ? [site] : []);

type Row = { id: number; documentId: string; code: string };

// `rowsAfter` = relationRowsAfter of single-relation.ts (passed in so this file has no relative import and stays loadable by the node test runner)
export function registerSiteSync(strapi: Core.Strapi, rowsAfter: (existing: any[], value: any) => any[]) {
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    if (!SITE_TYPES.includes(ctx.uid) || (ctx.action !== 'create' && ctx.action !== 'update')) return next();
    const data = ctx.params.data;
    if (!data || (data.sites === undefined && data.site === undefined)) {
      if (ctx.action === 'create') throw new errors.ValidationError('Choose at least one site');
      return next();
    }
    const sites: Row[] = await strapi.db.query('api::site.site').findMany({ select: ['id', 'documentId', 'code'] });
    const all = [...new Set(sites.map((s) => s.code))];
    const docOf = (code: string) => sites.find((s) => s.code === code)!.documentId;
    const codeOf = (r: { id?: any; documentId?: string }) => sites.find((s) => (r.documentId != null ? s.documentId === r.documentId : String(s.id) === String(r.id)))?.code;
    const existing = async () =>
      ctx.action === 'update'
        ? ((await strapi.documents(ctx.uid).findOne({ documentId: ctx.params.documentId, locale: ctx.params.locale, status: 'draft', populate: ['sites'], fields: ['site'] } as any)) ?? {})
        : {};

    if (data.sites !== undefined) {
      const cur: any = await existing();
      const codes = rowsAfter(cur.sites ?? [], data.sites).map(codeOf).filter((c): c is string => !!c);
      const derived = siteFromCodes(codes);
      if (derived) data.site = derived;
      else throw new errors.ValidationError('Choose at least one site');
    } else {
      const cur: any = await existing();
      const have = (cur.sites ?? []).map(codeOf).filter(Boolean);
      if (have.length) delete data.site; // `sites` is the truth: a bare `site` write must not contradict it
      else {
        const want = codesFromSite(data.site, all);
        if (!want.length) throw new errors.ValidationError('Choose at least one site');
        data.sites = want.map(docOf);
      }
    }
    return next();
  });
}
