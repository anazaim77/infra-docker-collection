import type { Core } from '@strapi/strapi';
import { PREVIEW_TYPES, renderPage, verifyToken } from '../../../utils/preview';

const originOf = (u?: string) => {
  try {
    return u ? new URL(u).origin : '';
  } catch {
    return '';
  }
};

export default ({ strapi }: { strapi: Core.Strapi }) => ({
  async render(ctx: any) {
    const { type, documentId } = ctx.params;
    const claims = verifyToken(strapi.config.get('admin.auth.secret') as string, ctx.query.token);
    // 401 for a missing/forged/expired token; same answer for a token issued for another document
    if (!claims || claims.t !== type || claims.d !== documentId || !PREVIEW_TYPES[type]) return ctx.unauthorized('Invalid or expired preview link');

    const cfg = PREVIEW_TYPES[type];
    const populate: Record<string, any> = {};
    if (cfg.image) populate[cfg.image] = true;
    if (cfg.sections) populate.sections = true;
    if (cfg.faq) populate.faq_items = true;
    const doc = await strapi.documents(cfg.uid as any).findOne({
      documentId,
      locale: claims.l,
      status: claims.s === 'published' ? 'published' : 'draft',
      populate,
    } as any);
    if (!doc) return ctx.notFound('Nothing to preview in this locale');

    // Own response headers replace the admin ones: no scripts at all, framing only by this site and the admin origin.
    const self = originOf(strapi.config.get('server.url') as string);
    const admin = originOf(strapi.config.get('admin.url') as string);
    ctx.set('Content-Security-Policy', [
      "default-src 'none'", "img-src 'self' data: https:", "media-src 'self' https:", "style-src 'unsafe-inline'",
      'frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com',
      "base-uri 'none'", "form-action 'none'", `frame-ancestors 'self' ${[self, admin].filter(Boolean).join(' ')}`.trim(),
    ].join('; '));
    ctx.remove('X-Frame-Options');
    ctx.set('Cache-Control', 'no-store');
    ctx.set('Referrer-Policy', 'strict-origin'); // origin only: the token in the query never leaves; YouTube refuses embeds without a referrer
    ctx.set('X-Robots-Tag', 'noindex, nofollow');
    ctx.type = 'text/html; charset=utf-8';
    ctx.body = renderPage(type, doc as any, claims.l, claims.s);
  },
});
