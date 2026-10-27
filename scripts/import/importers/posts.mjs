// blog <- news (both DBs), news-item <- articles (motmaina only; dr_tariq's 2 articles are unused, Q4). Category relation set on every locale row.
import { blank, dateOf, hasEn, idMap, publicId, rich, richBlank, text, upsert } from '../lib.mjs';

// `tags` is a varchar(255) string in Strapi, legacy is varchar(300): cut at the last whole tag
const fitTags = (v) => {
  const t = text(v);
  if (!t || t.length <= 255) return { value: t };
  const cut = t.slice(0, 255);
  const i = cut.lastIndexOf(',');
  return { value: (i > 0 ? cut.slice(0, i) : cut).trim(), lost: t };
};

const make = ({ name, table, uid, id, catUid, folder, sites }) => ({
  name,
  sites,
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const have = await legacy.columns(site.code, table);
    const cols = [id, 'Title_ar', 'Title_en', 'Content_ar', 'Content_en', 'Author', 'Tags', 'Category_ID', 'Order_In_List', 'Picture', 'Status', 'TimeStamp', 'slug', 'Schema'].filter((c) => c === id || have.has(c));
    const rows = await legacy.select(site.code, table, cols, `ORDER BY ${id}`);
    const r = report.row(site.code, table);
    r.source_rows = rows.length;
    const cats = await idMap(ctx, catUid);
    const lossy = (x, field, value, reason) => report.lossy.push({ site: site.code, table, legacy_id: x[id], field, value, reason });
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; lossy(x, 'Title_ar', null, 'empty required title, row skipped'); continue; }
      const o = { table, folder, legacyId: x[id] };
      const category = cats.get(x.Category_ID);
      if (!category) lossy(x, 'Category_ID', x.Category_ID, 'category not imported, relation left empty');
      if (!blank(x.Picture)) r.missing_files++; // cover_image: legacy files not reachable yet (Q6/Q8), M4.5 attaches
      const tags = fitTags(x.Tags);
      if (tags.lost) lossy(x, 'Tags', tags.lost, `longer than 255, cut to ${tags.value.length}`);
      let structured_data = null;
      if (!blank(x.Schema)) {
        try { structured_data = JSON.parse(x.Schema); } catch { lossy(x, 'Schema', null, 'invalid JSON, structured_data left empty'); }
      }
      const withEn = hasEn(x.Title_en) || !richBlank(x.Content_en);
      await upsert(ctx, table, {
        uid,
        legacyId: x[id],
        ar: { title: x.Title_ar.trim(), slug: text(x.slug), content: await rich(ctx, x.Content_ar, o) },
        en: withEn ? { title: text(x.Title_en) ?? x.Title_ar.trim(), content: await rich(ctx, x.Content_en, o) } : null,
        shared: {
          public_id: publicId(ctx, x[id]),
          author: text(x.Author),
          tags: tags.value,
          structured_data,
          category: category ?? null,
          sort_order: x.Order_In_List ?? 0,
        },
        published: x.Status === 1,
        date: dateOf(x.TimeStamp),
      });
    }
  },
});

export default [
  make({ name: 'blog', table: 'news', uid: 'api::blog.blog', id: 'News_ID', catUid: 'api::blog-category.blog-category', folder: 'blog' }),
  make({ name: 'news-item', table: 'articles', uid: 'api::news-item.news-item', id: 'Article_ID', catUid: 'api::news-category.news-category', folder: 'news', sites: ['motmaina'] }),
];
