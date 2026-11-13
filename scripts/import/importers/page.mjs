// page <- custome_pages (dr_tariq 9, motmaina 58) + Terms_Conditions_* of website_settings (one extra page per site).
// Sections: a page whose `code` equals a custome_pages_categories.code gets that category's active child pages as repeatable `sections`
// (exactly what backend PagesService.getPage does today). Every legacy row stays a page of its own too, so /pages/:id keeps resolving.
import { defaultCode, pickCode } from '../page-codes.mjs';
import { blank, dateOf, hasEn, isPublished, limitRows, publicId, rich, richBlank, text, upsert } from '../lib.mjs';

// `code` is unique across sites, so each site's Terms page gets its own: website-terms-and-conditions-motmaina / -dr_tariq
const termsCode = (site) => `website-terms-and-conditions-${site.code}`;

// dr_tariq pages the website/backend resolve by id (cms M4.9)
const DRT_LOOKUP_IDS = [2, 4, 8, 9, 10, 11, 12, 13];

export default {
  name: 'page',
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const have = await legacy.columns(site.code, 'custome_pages');
    const rows = await legacy.select(site.code, 'custome_pages', ['id', 'title_ar', 'title_en', 'brief_ar', 'brief_en', 'content_ar', 'content_en', 'status', 'created_at', ...['code', 'Category_ID'].filter((c) => have.has(c))], 'ORDER BY id');
    const cats = (await legacy.columns(site.code, 'custome_pages_categories')).size
      ? await legacy.select(site.code, 'custome_pages_categories', ['Category_ID', 'code'], 'ORDER BY Category_ID') : [];
    const r = report.row(site.code, 'custome_pages');
    r.source_rows = rows.length;
    // mini migration: the first N pages plus the ones code/backend look up (dr_tariq fixed ids, motmaina pages with a `code`); sections still read the full list
    const lookedUp = (x) => (site.code === 'dr_tariq' ? DRT_LOOKUP_IDS.includes(x.id) : !blank(x.code));
    const o = (id) => ({ table: 'custome_pages', folder: 'pages', legacyId: id });

    for (const x of limitRows(ctx, rows, lookedUp)) {
      if (blank(x.title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'custome_pages', legacy_id: x.id, field: 'title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const cat = text(x.code) ? cats.find((c) => c.code === x.code) : null;
      const kids = cat ? rows.filter((k) => k.Category_ID === cat.Category_ID && k.status === 1) : [];
      const sections = async (l) => {
        const out = [];
        for (const k of kids) {
          if (l === 'en' && blank(k.title_en) && richBlank(k.content_en)) continue;
          out.push({ title: (l === 'ar' ? text(k.title_ar) : text(k.title_en)) ?? text(k.title_ar) ?? `#${k.id}`, legacy_id: k.id, content: await rich(ctx, k[`content_${l}`], o(k.id)) });
        }
        return out;
      };
      const sectionsEn = await sections('en');
      const withEn = hasEn(x.title_en, x.brief_en) || !richBlank(x.content_en) || sectionsEn.length > 0;
      // cms F11 (LP-52): legacy code, else the site default (motmaina String(id), dr_tariq map); an existing code is kept, a re-import never blanks it
      const fallback = defaultCode(site.code, x.id);
      const existing = fallback && !text(x.code) ? await ctx.strapi.documents('api::page.page').findFirst({ locale: 'ar', status: 'draft', filters: { [site.legacyField]: x.id, site: { $in: [site.code, 'both'] } }, fields: ['code'] }) : null;
      const code = pickCode({ legacy: x.code, existing: existing?.code, fallback });
      await upsert(ctx, 'custome_pages', {
        uid: 'api::page.page',
        legacyId: x.id,
        ar: { title: x.title_ar.trim(), brief: text(x.brief_ar), content: await rich(ctx, x.content_ar, o(x.id)), sections: await sections('ar') },
        en: withEn ? { title: text(x.title_en) ?? x.title_ar.trim(), brief: text(x.brief_en), content: await rich(ctx, x.content_en, o(x.id)), sections: sectionsEn } : null,
        shared: { ...(code && { code }), public_id: publicId(ctx, x.id), sort_order: 0 },
        date: dateOf(x.created_at),
        publish: isPublished(x.status),
      });
    }

    // Terms & Conditions: no legacy id, found again by its code. Fixed public_id in a band above the 100000+ dr_tariq ids: a max+1 value (65) would clash
    // with a motmaina page created in /acp before the final import.
    const [t] = await legacy.select(site.code, 'website_settings', ['Terms_Conditions_ar', 'Terms_Conditions_en']);
    const rt = report.row(site.code, 'website_settings_terms');
    rt.source_rows = t ? 1 : 0;
    if (t) report.lossy.push({ site: site.code, table: 'website_settings', legacy_id: 'terms', field: 'Status', value: null, reason: 'no legacy status column, Terms page stays draft' });
    if (!t || richBlank(t.Terms_Conditions_ar)) { if (t) rt.skipped++; return; }
    const ot = { table: 'website_settings', folder: 'pages', legacyId: 'terms' };
    await upsert(ctx, 'website_settings_terms', {
      uid: 'api::page.page',
      ar: { title: 'الشروط والأحكام', content: await rich(ctx, t.Terms_Conditions_ar, ot) },
      en: !richBlank(t.Terms_Conditions_en) ? { title: 'Terms and Conditions', content: await rich(ctx, t.Terms_Conditions_en, ot) } : null,
      shared: { code: termsCode(site), public_id: site.code === 'motmaina' ? 900001 : 900002, sort_order: 0 },
      match: { code: termsCode(site) },
    });
  },
};
