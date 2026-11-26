import type { Core } from '@strapi/strapi';

// cms F9 (LP-47): blog and news get `seo` (community SEO plugin component + Twitter fields). The plugin generates nothing, so a
// Document Service middleware fills the EMPTY values from title, body and cover on create / update / publish; values an editor wrote are
// never touched, a deleted value is filled again on the next write. The pure logic is exported for the unit tests.
const TYPES = ['api::blog.blog', 'api::news-item.news-item'];
export const MAX = { metaTitle: 60, metaDescription: 160, ogTitle: 70, ogDescription: 200, twitter: 70, twitterDescription: 200 };

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const BLOCK = 'p|div|br|hr|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|section|article|figure|figcaption|pre';

/** Plain text of an HTML body: tags removed (block tags count as a space), entities decoded, whitespace collapsed. */
export function stripHtml(html: unknown): string {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(new RegExp(`</?(?:${BLOCK})\\b[^>]*>`, 'gi'), ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : NaN;
      if (!Number.isNaN(code)) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      return ENTITIES[String(name).toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cuts `text` to at most `max` characters at a word boundary (a single word longer than `max` is cut hard). */
export function cutWords(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (t.length <= max) return t;
  let end = max;
  if (t[end] !== ' ') {
    const space = t.lastIndexOf(' ', end);
    if (space > 0) end = space;
    else if (/[\ud800-\udbff]/.test(t[end - 1])) end -= 1; // hard cut: do not split a surrogate pair
  }
  return t.slice(0, end).trim();
}

export const cardFor = (hasImage: boolean) => (hasImage ? 'summary_large_image' : 'summary');

const empty = (v: unknown) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);
const put = (o: Record<string, any>, k: string, v: unknown) => {
  if (empty(o[k]) && !empty(v)) o[k] = v;
};

/** Media value as the Document Service takes it in a write: the numeric id (or documentId string) of a media object. */
export function mediaRef(v: any): number | string | null {
  if (empty(v)) return null;
  if (Array.isArray(v)) return mediaRef(v[0]);
  if (typeof v === 'object') return v.id ?? v.documentId ?? null;
  return v;
}

export interface SeoSource {
  title?: unknown;
  content?: unknown;
  cover?: unknown;
  /** Tag names in relation order (cms F19, LP-59): empty keywords become `a, b`. */
  tags?: string[];
  /** Public page URL (motmaina.com or business.motmaina.com) or null/empty when the entry has no site with a known URL: fills empty canonicalURL and openGraph.ogUrl. */
  url?: string | null;
}

const ROUTES: Record<string, string> = { 'api::blog.blog': 'blogs', 'api::news-item.news-item': 'news' };

export type CanonicalSite = 'motmaina' | 'motmaina_business';

/** Public detail URL for Blog / News, or null when the site / type / ids cannot form one.
 *  - motmaina: `{base}/{locale}/blogs|news/{slug}` (cms F19)
 *  - motmaina_business news only: `{base}/{locale}/news/{slug}` (TF-1916; same slug-only shape as marketing, business host)
 *  Slug is percent-encoded. Null when longer than 255 characters (canonicalURL / ogUrl `string` limit; cms F19 follow-up). */
export function pageUrl(
  base: unknown,
  uid: string,
  locale: unknown,
  slug: unknown,
  site: CanonicalSite | null | false,
): string | null {
  const b = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
  if (!b || !site || empty(locale) || empty(slug)) return null;
  if (site === 'motmaina') {
    if (!ROUTES[uid]) return null;
    const url = `${b}/${locale}/${ROUTES[uid]}/${encodeURIComponent(String(slug))}`;
    return url.length > 255 ? null : url;
  }
  // motmaina_business: news detail only (blogs / pages stay out of seo-fill for this site)
  if (uid !== 'api::news-item.news-item') return null;
  const url = `${b}/${locale}/news/${encodeURIComponent(String(slug))}`;
  return url.length > 255 ? null : url;
}

/** Returns `seo` with every empty value filled from `src`; non-empty values are kept. Input is not mutated. */
export function fillSeo(seo: Record<string, any> | null | undefined, src: SeoSource): Record<string, any> {
  const s: Record<string, any> = { ...(seo ?? {}) };
  const og: Record<string, any> = { ...(s.openGraph ?? {}) };
  const cover = mediaRef(src.cover);
  put(s, 'metaTitle', cutWords(src.title, MAX.metaTitle));
  put(s, 'metaDescription', cutWords(stripHtml(src.content), MAX.metaDescription));
  put(s, 'metaImage', cover);
  put(og, 'ogImage', cover);
  put(og, 'ogTitle', cutWords(s.metaTitle, MAX.ogTitle));
  put(og, 'ogDescription', cutWords(s.metaDescription, MAX.ogDescription));
  put(og, 'ogType', 'article');
  put(og, 'ogUrl', src.url);
  put(s, 'keywords', (src.tags ?? []).filter((t) => !empty(t)).join(', '));
  put(s, 'canonicalURL', src.url);
  // Twitter is derived (hidden in the form): always rewritten from the effective meta values
  s.twitterCard = 'summary_large_image';
  s.twitterTitle = cutWords(s.metaTitle, MAX.twitter) || null;
  s.twitterDescription = cutWords(s.metaDescription, MAX.twitterDescription) || null;
  s.twitterImage = mediaRef(s.metaImage);
  if (Object.keys(og).length) s.openGraph = og;
  return s;
}

/** A populated `seo` read from the database turned into write shape: media objects become ids, component ids stay (update in place). */
export function seoForWrite(seo: any): Record<string, any> | null {
  if (!seo || typeof seo !== 'object') return null;
  const rest = { ...seo };
  for (const k of ['createdAt', 'updatedAt', 'publishedAt', 'documentId', 'locale']) delete rest[k];
  for (const k of ['metaImage', 'twitterImage']) if (k in rest) rest[k] = mediaRef(rest[k]);
  if (rest.openGraph && typeof rest.openGraph === 'object') {
    const og = { ...rest.openGraph };
    if ('ogImage' in og) og.ogImage = mediaRef(og.ogImage);
    rest.openGraph = og;
  } else delete rest.openGraph;
  return rest;
}

const POPULATE = {
  cover_image: true,
  tags: { fields: ['name'] },
  sites: { fields: ['code'] },
  seo: { populate: { metaImage: true, twitterImage: true, openGraph: { populate: { ogImage: true } } } },
};
const TOUCHES = ['title', 'content', 'cover_image', 'seo', 'tags', 'slug', 'sites'];

// Relation value of a Document Service write -> refs (documentId string / numeric id). Array or {set} replaces; {connect}/{disconnect} edit `current`.
export function relationRefs(val: any, current: any[]): any[] {
  const ref = (v: any) => (v && typeof v === 'object' ? v.documentId ?? v.id : v);
  if (Array.isArray(val)) return val.map(ref);
  if (val && typeof val === 'object') {
    if (val.set) return val.set.map(ref);
    const gone = new Set((val.disconnect ?? []).map(ref));
    return [...current, ...(val.connect ?? []).map(ref)].filter((r) => !gone.has(r));
  }
  return current;
}

/** Tag names in the order of the `tags` relation as written (or stored); refs not found are skipped. */
async function tagNames(strapi: Core.Strapi, data: any, row: any): Promise<string[]> {
  if (!data || !('tags' in data)) return (row?.tags ?? []).map((t: any) => t.name);
  const refs = relationRefs(data.tags, (row?.tags ?? []).map((t: any) => t.documentId ?? t.id));
  const found: any[] = [];
  for (const r of refs) {
    const k = typeof r === 'number' ? { id: r } : { documentId: r };
    found.push(await strapi.db.query('api::tag.tag').findOne({ where: k, select: ['name'] }));
  }
  return found.filter(Boolean).map((t) => t.name);
}

/** Prefer motmaina when both are linked (existing marketing URL wins); then motmaina_business; else null (dr_tariq etc.). */
async function canonicalSite(strapi: Core.Strapi, data: any, row: any): Promise<CanonicalSite | null> {
  const refs =
    data && 'sites' in data
      ? relationRefs(data.sites, (row?.sites ?? []).map((s: any) => s.documentId))
      : (row?.sites ?? []).map((s: any) => s.documentId);
  let business = false;
  for (const r of refs) {
    const k = typeof r === 'number' ? { id: r } : { documentId: r };
    const code = (await strapi.db.query('api::site.site').findOne({ where: k, select: ['code'] }))?.code;
    if (code === 'motmaina') return 'motmaina';
    if (code === 'motmaina_business') business = true;
  }
  return business ? 'motmaina_business' : null;
}

export function registerSeoFill(strapi: Core.Strapi) {
  const busy = new Set<string>(); // publish writes the draft through the Document Service: do not run again for that write
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    const { action, uid, params } = ctx;
    if (!TYPES.includes(uid) || !['create', 'update', 'publish'].includes(action)) return next();
    // publish of several locales at once (locale '*' or a list) is left alone: the admin publishes one locale at a time
    if (action === 'publish' && typeof params.locale !== 'string' && params.locale != null) return next();
    if (action === 'publish' && params.locale === '*') return next();
    const key = `${uid}:${params.documentId}:${params.locale}`;
    if (action !== 'create' && busy.has(key)) return next();
    const data = params.data;
    // an update that touches none of the source fields (e.g. a visibility sync) is left alone
    if (action === 'update' && !(data && TOUCHES.some((f) => f in data))) return next();
    const row =
      action === 'create'
        ? null
        : await strapi.documents(uid).findOne({ documentId: params.documentId, locale: params.locale, status: 'draft', populate: POPULATE } as any);
    // no row = an update that creates a new locale of the document: fill from the payload alone
    const pick = (f: string) => (data && f in data ? data[f] : row?.[f]);
    const base = data && 'seo' in data ? data.seo : seoForWrite(row?.seo);
    const site = await canonicalSite(strapi, data, row);
    const siteBase =
      site === 'motmaina_business'
        ? strapi.config.get('server.productionBusinessSiteUrl')
        : strapi.config.get('server.productionSiteUrl');
    const url = pageUrl(siteBase, uid, params.locale ?? row?.locale ?? 'ar', pick('slug'), site);
    const filled = fillSeo(base, { title: pick('title'), content: pick('content'), cover: pick('cover_image'), tags: await tagNames(strapi, data, row), url });
    if (JSON.stringify(filled) === JSON.stringify(base ?? {})) return next();
    if (action === 'publish') {
      busy.add(key);
      try {
        await strapi.documents(uid).update({ documentId: params.documentId, locale: params.locale, data: { seo: filled } } as any);
      } finally {
        busy.delete(key);
      }
    } else {
      params.data = { ...(data ?? {}), seo: filled };
    }
    return next();
  });
}
