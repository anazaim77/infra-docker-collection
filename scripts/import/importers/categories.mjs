// blog-category <- news_categories, news-category <- articles_categories, video-category <- library_categories (dr_tariq),
// consultation-library-category <- library_categories (motmaina).
// Legacy categories have no slug: the auto-fields middleware generates it from name (same rules as backend slugify).
import { blank, hasEn, upsert } from '../lib.mjs';

const make = (name, table, uid, sites) => ({
  name,
  sites,
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, table, ['Category_ID', 'Category_en', 'Category_ar', 'Order_In_List', 'Status'], 'ORDER BY Category_ID');
    const r = report.row(site.code, table);
    r.source_rows = rows.length;
    for (const x of rows) {
      if (blank(x.Category_ar)) { r.skipped++; continue; } // ar name is required
      await upsert(ctx, table, {
        uid,
        legacyId: x.Category_ID,
        ar: { name: x.Category_ar.trim() },
        en: hasEn(x.Category_en) ? { name: x.Category_en.trim() } : null,
        shared: { sort_order: x.Order_In_List ?? 0 },
        publish: true, // lookups are always published (cms M3.12)
      });
    }
  },
});

export default [
  make('blog-category', 'news_categories', 'api::blog-category.blog-category'),
  make('news-category', 'articles_categories', 'api::news-category.news-category'),
  make('video-category', 'library_categories', 'api::video-category.video-category', ['dr_tariq']),
  make('consultation-library-category', 'library_categories', 'api::consultation-library-category.consultation-library-category', ['motmaina']),
];
