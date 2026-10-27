// `run.mjs --check-html`: runs rewriteHtml over legacy rich text without creating documents (cms M4.3 e2e; M4.4 supersedes it per type).
// Prints per-field stats; exits non-zero if any data:image survives or an output exceeds 1 MB.
import { rewriteHtml } from '../html.mjs';

const FIELDS = [{ site: 'motmaina', table: 'news', folder: 'blog', id: 'News_ID', cols: ['Content_ar', 'Content_en'] },
  { site: 'motmaina', table: 'custome_pages', folder: 'pages', id: 'id', cols: ['content_ar', 'content_en'] }]; // has legacy-host (motmaina.com) images

export default {
  name: 'html-check',
  sites: ['motmaina'],
  async run(ctx) {
    for (const f of FIELDS.filter((x) => x.site === ctx.site.code)) {
      const rows = await ctx.legacy.select(ctx.site.code, f.table, [f.id, ...f.cols], 'ORDER BY ' + f.id);
      ctx.report.row(ctx.site.code, f.table).source_rows = rows.length;
      let maxIn = 0, maxOut = 0, left = 0, withB64 = 0;
      for (const r of rows) {
        for (const c of f.cols) {
          const html = r[c];
          if (!html) continue;
          if (/data:image/i.test(html)) withB64++;
          const out = await rewriteHtml(ctx, html, { table: f.table, folder: f.folder, legacyId: r[f.id] });
          maxIn = Math.max(maxIn, Buffer.byteLength(html));
          maxOut = Math.max(maxOut, Buffer.byteLength(out));
          if (/data:image/i.test(out)) left++;
        }
      }
      console.log(`check ${f.table}: fields_with_base64=${withB64} fields_still_with_data_image=${left} largest_in=${maxIn} largest_out=${maxOut}`);
      if (left || maxOut >= 1024 * 1024) throw new Error('html-check failed: data:image left or output >= 1 MB');
    }
  },
};
