// publisher <- dr_tariq clients, only ID 2 (Jarir) and 4 (Dar Al-Hadara); 1 is a duplicate, 3 is test data (plan §4). ar only.
import { blank, text, upsert } from '../lib.mjs';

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
      // logo: legacy files are not reachable yet (Q6/Q8) -> field left empty, counted. M4.5 attaches them.
      if (!blank(x.Picture)) r.missing_files++;
      await upsert(ctx, 'clients', {
        uid: 'api::publisher.publisher',
        legacyId: x.Client_ID,
        ar: { name: x.Title_ar.trim() },
        shared: { url: text(x.Client_Link), sort_order: x.Order_In_List ?? 0 },
        published: x.Status === 1,
      });
    }
  },
};
