// banner <- website_slider only. Website_Slider / Mobile_Slider flags -> placement home-web / home-mobile; a slide with both flags becomes two banners
// (placement is required and single-valued). Categories are not migrated. `image` is required (cms F6): a slide without a usable image is skipped and listed under LOSSY / SKIPPED VALUES; Slide_Image_Phone is not imported.

import { blank, dateOf, hasEn, isPublished, limitRows, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';

const PLACEMENTS = [['Website_Slider', 'home-web'], ['Mobile_Slider', 'home-mobile']];

export default {
  name: 'banner',
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const have = await legacy.columns(site.code, 'website_slider');
    const all = await legacy.select(site.code, 'website_slider', ['Slide_ID', 'Title_ar', 'Title_en', 'SubTitle_ar', 'SubTitle_en', 'Slide_Caption_ar', 'Slide_Caption_en',
      'Slide_Image', 'Target_Link', 'Order_In_List', 'Status', 'Date', ...['Website_Slider', 'Mobile_Slider'].filter((c) => have.has(c))], 'ORDER BY Slide_ID');
    const rows = limitRows(ctx, all);
    const r = report.row(site.code, 'website_slider');
    r.source_rows = all.length;
    for (const x of rows) {
      // dr_tariq's table has no flags: every slide is the home hero (web)
      const places = have.has('Website_Slider') ? PLACEMENTS.filter(([c]) => x[c] === 1).map(([, p]) => p) : ['home-web'];
      if (!places.length) { r.skipped++; report.lossy.push({ site: site.code, table: 'website_slider', legacy_id: x.Slide_ID, field: 'placement', value: null, reason: 'neither Website_Slider nor Mobile_Slider set, row skipped' }); continue; }
      const image = await attachMedia(ctx, { table: 'website_slider', row: x, id: x.Slide_ID, columns: ['Slide_Image'], folder: 'banners' });
      if (!image) { r.skipped++; report.lossy.push({ site: site.code, table: 'website_slider', legacy_id: x.Slide_ID, field: 'Slide_Image', value: blank(x.Slide_Image) ? null : String(x.Slide_Image).trim(), reason: blank(x.Slide_Image) ? 'no image, banner image is required, row skipped' : 'image file not available, banner image is required, row skipped' }); continue; }
      for (const placement of places) {
        if (blank(x.Title_ar)) report.lossy.push({ site: site.code, table: 'website_slider', legacy_id: x.Slide_ID, field: 'Title_ar', value: null, reason: 'empty required title, "Slide <id>" used' });
        const title = text(x.Title_ar) ?? `Slide ${x.Slide_ID}`;
        await upsert(ctx, 'website_slider', {
          uid: 'api::banner.banner',
          legacyId: x.Slide_ID,
          match: { [site.legacyField]: x.Slide_ID, placement },
          ar: { title, subtitle: text(x.SubTitle_ar), caption: text(x.Slide_Caption_ar) },
          en: hasEn(x.Title_en, x.SubTitle_en, x.Slide_Caption_en) ? { title: text(x.Title_en) ?? title, subtitle: text(x.SubTitle_en), caption: text(x.Slide_Caption_en) } : null,
          shared: { placement, link_url: text(x.Target_Link), sort_order: x.Order_In_List ?? 0, image },
          date: dateOf(x.Date),
          publish: isPublished(x.Status),
        });
      }
    }
  },
};
