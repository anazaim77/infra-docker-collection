// book <- dr_tariq services (+ publishers via services_bookstore, only publishers 2 and 4 exist). ar only: Title_en values are junk (decided).
import { blank, dateOf, idMap, isPublished, limitRows, rich, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';

export default {
  name: 'book',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const all = await legacy.select(site.code, 'services', ['Service_ID', 'Title_ar', 'Content_ar', 'Link', 'Icon', 'Original_Img', 'Order_In_List', 'Status', 'Date'], 'ORDER BY Service_ID');
    const rows = limitRows(ctx, all);
    const links = await legacy.select(site.code, 'services_bookstore', ['Service_ID', 'Client_ID'], 'ORDER BY ID');
    const r = report.row(site.code, 'services');
    r.source_rows = all.length;
    const pubs = await idMap(ctx, 'api::publisher.publisher');
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'services', legacy_id: x.Service_ID, field: 'Title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const publishers = [];
      for (const l of links.filter((l) => l.Service_ID === x.Service_ID)) {
        if (pubs.has(l.Client_ID)) publishers.push(pubs.get(l.Client_ID));
        else report.lossy.push({ site: site.code, table: 'services_bookstore', legacy_id: x.Service_ID, field: 'Client_ID', value: l.Client_ID, reason: 'publisher not imported (only 2 and 4), link skipped' });
      }
      // cover_image = Original_Img, else Icon (books 7-16 only have the thumbnail)
      const cover_image = await attachMedia(ctx, { table: 'services', row: x, id: x.Service_ID, columns: ['Original_Img', 'Icon'], folder: 'books' });
      await upsert(ctx, 'services', {
        uid: 'api::book.book',
        legacyId: x.Service_ID,
        ar: { title: x.Title_ar.trim(), description: await rich(ctx, x.Content_ar, { table: 'services', folder: 'books', legacyId: x.Service_ID }) },
        shared: { buy_url: text(x.Link), publishers, sort_order: x.Order_In_List ?? 0, ...(cover_image && { cover_image }) },
        date: dateOf(x.Date),
        publish: isPublished(x.Status),
      });
    }
  },
};
