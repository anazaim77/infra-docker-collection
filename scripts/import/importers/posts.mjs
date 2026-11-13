// blog <- news (both DBs), news-item <- articles (motmaina only; dr_tariq's 2 articles are unused, Q4). Category relation set on every locale row.
import { blank, dateOf, hasEn, idMap, isPublished, limitRows, publicId, rich, richBlank, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';
import { tagIds } from '../tags.mjs';
import { makeAuthorResolver } from '../authors.mjs';

const make = ({ name, table, uid, id, catUid, folder, sites }) => ({
  name,
  sites,
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const have = await legacy.columns(site.code, table);
    const cols = [id, 'Title_ar', 'Title_en', 'Content_ar', 'Content_en', 'Author', 'Tags', 'Category_ID', 'Order_In_List', 'Picture', 'Status', 'TimeStamp', 'slug', 'Schema'].filter((c) => c === id || have.has(c));
    const all = await legacy.select(site.code, table, cols, `ORDER BY ${id}`);
    const rows = limitRows(ctx, all);
    const r = report.row(site.code, table);
    r.source_rows = all.length;
    const cats = await idMap(ctx, catUid);
    const authorRef = ctx.authorRef ??= await makeAuthorResolver(ctx.strapi); // string `author` stays (fallback), the relation points at the Author (cms F10)
    const lossy = (x, field, value, reason) => report.lossy.push({ site: site.code, table, legacy_id: x[id], field, value, reason });
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; lossy(x, 'Title_ar', null, 'empty required title, row skipped'); continue; }
      const o = { table, folder, legacyId: x[id] };
      const category = cats.get(x.Category_ID);
      if (!category) lossy(x, 'Category_ID', x.Category_ID, 'category not imported, relation left empty');
      const cover_image = await attachMedia(ctx, { table, row: x, id: x[id], columns: ['Picture'], folder });
      const faq_items = [];
      if (!blank(x.Schema)) {
        let json;
        try { json = JSON.parse(x.Schema); } catch { lossy(x, 'Schema', null, 'invalid JSON, faq_items left empty'); }
        if (json !== undefined) {
          const nodes = [json].flat().flatMap((n) => [n, ...(Array.isArray(n?.['@graph']) ? n['@graph'] : [])]);
          const faqs = nodes.filter((n) => n?.['@type'] === 'FAQPage');
          if (!faqs.length) lossy(x, 'Schema', String(x.Schema).slice(0, 200), 'not a FAQPage, not imported');
          else {
            const dropped = nodes.filter((n) => n?.['@type'] !== 'FAQPage' && !n?.['@graph']).map((n) => n?.['@type']);
            if (dropped.length) lossy(x, 'Schema', dropped.join(','), 'non-FAQ JSON-LD nodes dropped (only FAQPage is imported)');
          }
          for (const q of faqs.flatMap((n) => [n.mainEntity].flat())) {
            const question = text(q?.name), answer = text(q?.acceptedAnswer?.text);
            if (question && answer) faq_items.push({ question, answer });
            else lossy(x, 'Schema', JSON.stringify(q ?? null).slice(0, 200), 'FAQ entry without question or answer, skipped');
          }
        }
      }
      r.faq_items += faq_items.length;
      const withEn = hasEn(x.Title_en) || !richBlank(x.Content_en);
      await upsert(ctx, table, {
        uid,
        legacyId: x[id],
        ar: { title: x.Title_ar.trim(), slug: text(x.slug), content: await rich(ctx, x.Content_ar, o), faq_items },
        en: withEn ? { title: text(x.Title_en) ?? x.Title_ar.trim(), content: await rich(ctx, x.Content_en, o) } : null,
        shared: {
          public_id: publicId(ctx, x[id]),
          author: text(x.Author),
          author_ref: await authorRef(x.Author, (f, v, why) => lossy(x, f, v, why)),
          tags: have.has('Tags') ? await tagIds(ctx, x.Tags, (f, v, why) => lossy(x, f, v, why)) : [],
          category: category ?? null,
          sort_order: x.Order_In_List ?? 0,
          ...(cover_image && { cover_image }),
        },
        date: dateOf(x.TimeStamp),
        publish: isPublished(x.Status),
      });
    }
  },
});

export default [
  make({ name: 'blog', table: 'news', uid: 'api::blog.blog', id: 'News_ID', catUid: 'api::blog-category.blog-category', folder: 'blog' }),
  make({ name: 'news-item', table: 'articles', uid: 'api::news-item.news-item', id: 'Article_ID', catUid: 'api::news-category.news-category', folder: 'news', sites: ['motmaina'] }),
];
