// site <- website_settings + website_contacts (one row each per DB). Credential columns are never selected.
import { blank, hasEn, text } from '../lib.mjs';

const SETTINGS = ['ID', 'Website_Title_en', 'Website_Title_ar', 'Website_Email', 'Website_PhoneNo', 'SEO_Keyword_en', 'SEO_Keyword_ar',
  'SEO_Desc_en', 'SEO_Desc_ar', 'SEO_Title_en', 'SEO_Title_ar', 'IOS_link', 'Android_link'];
// GooglePlus has no platform in the shared.social-link enum -> dropped
const SOCIAL = { Twitter: 'twitter', Instagram: 'instagram', Facebook: 'facebook', Snapchat: 'snapchat', Youtube: 'youtube',
  LinkedIn: 'linkedin', Pinterest: 'pinterest', WhatsApp: 'whatsapp', Telegram: 'telegram', Vimeo: 'vimeo', Tiktok: 'tiktok' };

// address is a plain text field; legacy values carry <br /> line breaks
const plain = (v) => text(blank(v) ? v : String(v).replace(/<br\s*\/?>/gi, '\n'));

const seo = (s, l) => {
  const o = { meta_title: text(s[`SEO_Title_${l}`]), meta_description: text(s[`SEO_Desc_${l}`]), keywords: text(s[`SEO_Keyword_${l}`]) };
  return Object.values(o).some(Boolean) ? o : undefined;
};

export default {
  name: 'site',
  async run(ctx) {
    const { site, legacy, strapi, report } = ctx;
    const settings = await legacy.select(site.code, 'website_settings', SETTINGS);
    const have = await legacy.columns(site.code, 'website_contacts');
    const contacts = await legacy.select(site.code, 'website_contacts', ['ID', 'Email', 'Phone', 'Company_Address_en', 'Company_Address_ar',
      'Latitude', 'Longitude', ...Object.keys(SOCIAL)].filter((col) => have.has(col)));
    const rs = report.row(site.code, 'website_settings');
    const rc = report.row(site.code, 'website_contacts');
    rs.source_rows = settings.length;
    rc.source_rows = contacts.length;
    const s = settings[0];
    const c = contacts[0] ?? {};
    if (!s) { rs.skipped++; return; }
    rc.skipped += Math.max(contacts.length - 1, 0); // one site entry per DB

    const social_links = Object.entries(SOCIAL).filter(([col]) => !blank(c[col])).map(([col, platform]) => ({ platform, url: String(c[col]).trim() }));
    const docs = strapi.documents('api::site.site');
    const name = (await docs.findFirst({ locale: 'ar', filters: { code: site.code } })).name;

    // Phone is INT in website_contacts (0 = unset); keep as string. Contact email/phone win over settings.
    const shared = {
      code: site.code,
      name,
      email: text(c.Email) ?? text(s.Website_Email),
      phone: Number(c.Phone) > 0 ? String(c.Phone) : text(s.Website_PhoneNo),
      social_links,
      latitude: text(c.Latitude),
      longitude: text(c.Longitude),
      ios_url: text(s.IOS_link),
      android_url: text(s.Android_link),
    };
    const loc = (l) => ({ site_title: text(s[`Website_Title_${l}`]), seo: seo(s, l), address: plain(c[`Company_Address_${l}`]) });
    await docs.update({ documentId: site.documentId, locale: 'ar', data: { ...shared, ...loc('ar') } });
    rs.updated++;
    if (hasEn(s.Website_Title_en, s.SEO_Title_en, s.SEO_Desc_en, s.SEO_Keyword_en, c.Company_Address_en)) {
      await docs.update({ documentId: site.documentId, locale: 'en', data: { ...shared, ...loc('en') } });
    }
    rc.updated++;
    // not imported: Embed_Map (field removed, cms F7); Website_Desc_*, Website_Message_*; the organization copy fields (description, alternate_name, knows_about, founding_date) are editor-owned, never touched by the import; Terms_Conditions_* (-> page, M4.4), GooglePlus
  },
};
