// publisher <- dr_tariq clients, only ID 2 (Jarir) and 4 (Dar Al-Hadara); 1 is a duplicate, 3 is test data (plan §4). ar only.
import { blank, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';

const KEEP = new Set([2, 4]);

export default {
  name: 'publisher',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'clients', ['Client_ID', 'Title_ar', 'Client_Link', 'Picture', 'Order_In_List', 'Status'], 'ORDER BY Client_ID');
    const r = report.row(site.code, 'clients');
    r.source_rows = rows.length;
    for (const x of rows) {
      if (!KEEP.has(x.Client_ID) || blank(x.Title_ar)) { r.skipped++; continue; }
      const logo = await attachMedia(ctx, { table: 'clients', row: x, id: x.Client_ID, columns: ['Picture'], folder: 'publishers' });
      await upsert(ctx, 'clients', {
        uid: 'api::publisher.publisher',
        legacyId: x.Client_ID,
        ar: { name: x.Title_ar.trim() },
        shared: { url: text(x.Client_Link), sort_order: x.Order_In_List ?? 0, ...(logo && { logo }) },
        publish: true, // lookups are always published (cms M3.12)
      });
    }
  },
};
