// dr_tariq only: album <- albums, achievement <- counting, about <- aboutus.
import { blank, dateOf, hasEn, rich, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';

const album = {
  name: 'album',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'albums', ['Album_ID', 'Title_ar', 'Title_en', 'Subtitle_ar', 'Subtitle_en', 'Content_ar', 'Content_en', 'Original_Img', 'Thumbnail', 'Order_In_List', 'Status', 'Date'], 'ORDER BY Album_ID');
    const r = report.row(site.code, 'albums');
    r.source_rows = rows.length;
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'albums', legacy_id: x.Album_ID, field: 'Title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const image = await attachMedia(ctx, { table: 'albums', row: x, id: x.Album_ID, columns: ['Original_Img', 'Thumbnail'], folder: 'albums' });
      await upsert(ctx, 'albums', {
        uid: 'api::album.album',
        legacyId: x.Album_ID,
        ar: { title: x.Title_ar.trim(), subtitle: text(x.Subtitle_ar), description: text(x.Content_ar) },
        en: hasEn(x.Title_en, x.Subtitle_en, x.Content_en) ? { title: text(x.Title_en) ?? x.Title_ar.trim(), subtitle: text(x.Subtitle_en), description: text(x.Content_en) } : null,
        shared: { sort_order: x.Order_In_List ?? 0, ...(image && { image }) },
        date: dateOf(x.Date),
      });
    }
  },
};

// counting: ar only (Title_en / Icon empty). `Total` is free text ("1998", "1991 - 1996", "--") -> `period` as-is, "--" = empty (cms M3.8).
const achievement = {
  name: 'achievement',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'counting', ['ID', 'Title_ar', 'Icon', 'Total', 'Status', 'created_at'], 'ORDER BY ID');
    const r = report.row(site.code, 'counting');
    r.source_rows = rows.length;
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'counting', legacy_id: x.ID, field: 'Title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const total = text(x.Total);
      const icon = await attachMedia(ctx, { table: 'counting', row: x, id: x.ID, columns: ['Icon'], folder: 'achievements' });
      await upsert(ctx, 'counting', {
        uid: 'api::achievement.achievement',
        legacyId: x.ID,
        ar: { title: x.Title_ar.trim() },
        shared: { period: total && total !== '--' ? total : null, sort_order: 0, ...(icon && { icon }) },
        date: dateOf(x.created_at),
      });
    }
  },
};

const about = {
  name: 'about',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'aboutus', ['ID', 'Content_ar', 'Content_en', 'Vision_ar', 'Vision_en', 'Mission_ar', 'Mission_en', 'Message_ar', 'Message_en', 'Picture', 'Date'], 'ORDER BY ID');
    const r = report.row(site.code, 'aboutus');
    r.source_rows = rows.length;
    for (const x of rows) {
      const image = await attachMedia(ctx, { table: 'aboutus', row: x, id: x.ID, columns: ['Picture'], folder: 'about' });
      const o = { table: 'aboutus', folder: 'about', legacyId: x.ID };
      const loc = async (l) => ({ content: await rich(ctx, x[`Content_${l}`], o), vision: await rich(ctx, x[`Vision_${l}`], o), mission: await rich(ctx, x[`Mission_${l}`], o), message: await rich(ctx, x[`Message_${l}`], o) });
      const en = await loc('en');
      await upsert(ctx, 'aboutus', {
        uid: 'api::about.about',
        legacyId: x.ID,
        ar: await loc('ar'),
        en: Object.values(en).some(Boolean) ? en : null,
        shared: { sort_order: 0, ...(image && { image }) },
        date: dateOf(x.Date),
      });
    }
  },
};

export default [album, achievement, about];
