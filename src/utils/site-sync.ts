import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';

// cms F14 (LP-54): `sites` (many-to-many to Site) is the only site field. Rule: an entry needs at least one site
// (create without sites, or an update that leaves none, is rejected: "Choose at least one site").
export const SITE_TYPES = [
  'api::achievement.achievement', 'api::album.album', 'api::banner.banner', 'api::blog-category.blog-category', 'api::blog.blog', 'api::book.book',
  'api::consultation-library-category.consultation-library-category', 'api::consultation-library.consultation-library', 'api::news-category.news-category',
  'api::news-item.news-item', 'api::page.page', 'api::partner.partner', 'api::publisher.publisher', 'api::question-answer.question-answer',
  'api::question.question', 'api::video-category.video-category', 'api::video-episode.video-episode', 'api::video-program.video-program',
];

// `rowsAfter` = relationRowsAfter of single-relation.ts (passed in so this file has no relative import and stays loadable by the node test runner)
export function registerSiteSync(strapi: Core.Strapi, rowsAfter: (existing: any[], value: any) => any[]) {
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    if (!SITE_TYPES.includes(ctx.uid) || (ctx.action !== 'create' && ctx.action !== 'update')) return next();
    const sites = ctx.params.data?.sites;
    if (sites === undefined) {
      if (ctx.action === 'create') throw new errors.ValidationError('Choose at least one site');
      // cms F14 follow-up 4: `sites` is required, and a NEW locale row (created by an update without `sites`, e.g. the importer's `en` row) would have no link and could not be
      // published ("sites must be defined."). `sites` is not localized, so it gets the sites of the document's existing row.
      const docs = strapi.documents(ctx.uid);
      const row: any = await docs.findOne({ documentId: ctx.params.documentId, locale: ctx.params.locale, status: 'draft' } as any);
      if (!row) {
        const other: any = (await docs.findMany({ filters: { documentId: ctx.params.documentId }, locale: '*', status: 'draft', populate: ['sites'] } as any))[0];
        if (other?.sites?.length) ctx.params.data = { ...ctx.params.data, sites: { connect: other.sites.map((x: any) => x.documentId) } };
      }
      return next();
    }
    const cur: any =
      ctx.action === 'update'
        ? ((await strapi.documents(ctx.uid).findOne({ documentId: ctx.params.documentId, locale: ctx.params.locale, status: 'draft', populate: ['sites'] } as any)) ?? {})
        : {};
    if (rowsAfter(cur.sites ?? [], sites).length === 0) throw new errors.ValidationError('Choose at least one site');
    return next();
  });
}
