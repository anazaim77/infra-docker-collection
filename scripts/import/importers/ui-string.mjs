// ui-string <- dr_tariq localization (1458 rows). `key` is unique: duplicate / empty keys are skipped and reported.
import { blank, dateOf, text, upsert } from '../lib.mjs';

export default {
  name: 'ui-string',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'localization', ['ID', 'Key', 'String_ar', 'String_en', 'Created_at'], 'ORDER BY ID');
    const r = report.row(site.code, 'localization');
    r.source_rows = rows.length;
    const seen = new Map(); // key is unique under a case/accent-insensitive collation
    for (const x of rows) {
      const skip = (reason) => { r.skipped++; report.lossy.push({ site: site.code, table: 'localization', legacy_id: x.ID, field: 'Key', value: x.Key, reason }); };
      const key = text(x.Key);
      if (!key) { skip('empty key, row skipped'); continue; }
      const norm = key.toLowerCase();
      if (seen.has(norm)) { skip(`duplicate of key already imported from legacy id ${seen.get(norm)}, row skipped`); continue; }
      seen.set(norm, x.ID);
      if (blank(x.String_ar)) { skip('empty String_ar (value is required), row skipped'); continue; }
      await upsert(ctx, 'localization', {
        uid: 'api::ui-string.ui-string',
        legacyId: x.ID,
        ar: { value: x.String_ar.trim() },
        en: !blank(x.String_en) ? { value: x.String_en.trim() } : null,
        shared: { key, sort_order: 0 },
        published: true, // no Status column
        date: dateOf(x.Created_at),
      });
    }
  },
};
