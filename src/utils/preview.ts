import { createHmac, timingSafeEqual } from 'node:crypto';
import { Parser } from 'htmlparser2';

// Lightweight preview (cms M2.8): the admin Preview handler (config/admin.ts) returns a short-lived signed URL,
// the public-looking route /preview/:type/:documentId (src/api/preview) verifies it and renders the draft as plain HTML.

// ---- which types have a preview and how they map to a page ----
type Cfg = { uid: string; body?: string; image?: string; sections?: boolean; faq?: boolean; byline?: boolean };
export const PREVIEW_TYPES: Record<string, Cfg> = {
  blog: { uid: 'api::blog.blog', body: 'content', image: 'cover_image', faq: true, byline: true },
  'news-item': { uid: 'api::news-item.news-item', body: 'content', image: 'cover_image', faq: true, byline: true },
  page: { uid: 'api::page.page', body: 'content', image: 'image', sections: true },
  'consultation-library': { uid: 'api::consultation-library.consultation-library', body: 'content', image: 'cover_image', byline: true },
  'video-program': { uid: 'api::video-program.video-program', body: 'description', image: 'image', byline: true },
};
export const typeOfUid = (uid: string) => Object.keys(PREVIEW_TYPES).find((k) => PREVIEW_TYPES[k].uid === uid);

// ---- signed token: base64url(json).hmac ----
export const TOKEN_TTL_SECONDS = 5 * 60;
export type PreviewClaims = { t: string; d: string; l: string; s: string; e: number };
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');
const mac = (secret: string, body: string) => createHmac('sha256', secret).update(`preview.${body}`).digest();

export function signToken(secret: string, c: Omit<PreviewClaims, 'e'>, now = Date.now()): string {
  const body = b64(JSON.stringify({ ...c, e: Math.floor(now / 1000) + TOKEN_TTL_SECONDS }));
  return `${body}.${b64(mac(secret, body))}`;
}

export function verifyToken(secret: string, token: unknown, now = Date.now()): PreviewClaims | null {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const given = Buffer.from(sig, 'base64url');
  const want = mac(secret, body);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (typeof c?.e !== 'number' || c.e < Math.floor(now / 1000)) return null;
    if (![c.t, c.d, c.l, c.s].every((v) => typeof v === 'string')) return null;
    return c;
  } catch {
    return null;
  }
}

// ---- HTML sanitizer (allow-list, htmlparser2 tokenizer; text and attribute values are re-escaped) ----
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const VOID = new Set(['br', 'hr', 'img', 'col', 'wbr']);
const TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'small', 'mark', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'figure', 'figcaption', 'img', 'iframe', 'dl', 'dt', 'dd', 'abbr', 'cite', 'q', 'wbr',
]);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'title', 'object', 'embed', 'svg', 'math', 'select', 'option']);
const ATTRS = new Set(['alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'dir', 'lang', 'start', 'scope', 'align', 'valign', 'border', 'cellpadding', 'cellspacing', 'span', 'frameborder', 'allowfullscreen']);
const EMBED = /^https:\/\/(www\.youtube\.com|www\.youtube-nocookie\.com|player\.vimeo\.com)\/embed\//i;
const SAFE_URL = /^(https?:|mailto:|tel:|\/|#|\?|\.)/i;

// Scheme check on the decoded value with control chars / spaces removed (catches "java\nscript:" and entity tricks).
const safeUrl = (v: string, imgData = false) => {
  const t = v.replace(/[\u0000- \u007f-\u009f]+/g, '');
  if (imgData && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(t)) return true;
  return SAFE_URL.test(t);
};
const safeStyle = (v: string) =>
  v.split(';').map((d) => d.trim()).filter((d) => d && !/url\s*\(|expression|@import|behavior|binding|\\|\/\*|position\s*:\s*fixed/i.test(d)).join(';');

export function sanitizeHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return '';
  let out = '';
  let skip = 0; // depth inside a dropped-with-content element
  const stack: boolean[] = []; // true = the open tag was emitted
  const p = new Parser(
    {
      onopentag(name, attribs) {
        if (skip) { if (DROP_WITH_CONTENT.has(name)) skip++; return; }
        if (DROP_WITH_CONTENT.has(name)) { skip = 1; return; }
        if (!TAGS.has(name)) { if (!VOID.has(name)) stack.push(false); return; }
        let a = '';
        for (const [k, v] of Object.entries(attribs)) {
          if (ATTRS.has(k)) a += ` ${k}="${esc(v)}"`;
          else if (k === 'style') { const s = safeStyle(v); if (s) a += ` style="${esc(s)}"`; }
          else if (k === 'href' && name === 'a' && safeUrl(v)) a += ` href="${esc(v)}" rel="noopener noreferrer nofollow"`;
          else if (k === 'src' && name === 'img' && safeUrl(v, true)) a += ` src="${esc(v)}"`;
          else if (k === 'src' && name === 'iframe' && EMBED.test(v)) a += ` src="${esc(v)}" allow="encrypted-media; fullscreen"`;
        }
        if (name === 'iframe' && !a.includes(' src=')) { stack.push(false); return; }
        out += `<${name}${a}>`;
        if (!VOID.has(name)) stack.push(true);
      },
      ontext(t) { if (!skip) out += esc(t); },
      onclosetag(name) {
        if (skip) { if (DROP_WITH_CONTENT.has(name)) skip--; return; }
        if (VOID.has(name)) return;
        if (stack.pop()) out += `</${name}>`;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true }
  );
  p.write(html);
  p.end();
  return out;
}

// ---- page ----
export function renderPage(type: string, doc: Record<string, any>, locale: string, status: string): string {
  const cfg = PREVIEW_TYPES[type];
  const rtl = locale === 'ar';
  const media = cfg.image ? doc[cfg.image] : null;
  const img = media?.url && safeUrl(String(media.url)) ? `<img class="cover" src="${esc(media.url)}" alt="${esc(media.alternativeText || '')}">` : '';
  const meta = [cfg.byline ? doc.author : null, doc.published_date ? new Date(doc.published_date).toISOString().slice(0, 10) : null]
    .filter(Boolean).map((m) => esc(String(m))).join(' · ');
  const sections = cfg.sections
    ? (doc.sections || []).map((s: any) => `<section><h2>${esc(s.title || '')}</h2>${sanitizeHtml(s.content)}</section>`).join('')
    : '';
  const faq = cfg.faq && doc.faq_items?.length
    ? `<section><h2>FAQ</h2>${doc.faq_items.map((f: any) => `<h3>${esc(f.question || '')}</h3><p>${esc(f.answer || '')}</p>`).join('')}</section>`
    : '';
  return `<!doctype html>
<html lang="${esc(locale)}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(doc.title || 'Preview')}</title>
<style>
body{margin:0;font:16px/1.7 system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;color:#1d2433;background:#fff}
main{max-width:760px;margin:0 auto;padding:16px 20px 48px}
.badge{display:inline-block;font-size:12px;padding:2px 8px;border-radius:10px;background:${status === 'draft' ? '#fdf4dc' : '#e1f4e5'};color:#333}
h1{line-height:1.3;margin:.4em 0}.meta{color:#667}.brief{font-size:1.1em;color:#445}
img{max-width:100%;height:auto}.cover{display:block;margin:12px 0}
table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #ccd;padding:4px 8px}
iframe{max-width:100%}blockquote{margin:1em 0;padding:0 1em;border-inline-start:4px solid #ccd}
</style></head><body><main>
<span class="badge">${status === 'draft' ? 'Draft preview' : 'Published'} · ${esc(locale)}</span>
<h1>${esc(doc.title || '')}</h1>${meta ? `<div class="meta">${meta}</div>` : ''}${doc.brief ? `<p class="brief">${esc(doc.brief)}</p>` : ''}${img}
<article>${sanitizeHtml(cfg.body ? doc[cfg.body] : '')}${sections}${faq}</article>
</main></body></html>`;
}
