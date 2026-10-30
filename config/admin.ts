import type { Core } from '@strapi/strapi';
import { signToken, typeOfUid } from '../src/utils/preview';

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Admin => ({
  auth: {
    secret: env('ADMIN_JWT_SECRET')!,
    // doc 06 Sessions: 30-min access token, 1-h idle timeout, 7-day maximum session (seconds).
    sessions: {
      accessTokenLifespan: 30 * 60,
      idleRefreshTokenLifespan: 60 * 60,
      idleSessionLifespan: 60 * 60,
      maxRefreshTokenLifespan: 7 * 24 * 60 * 60,
      maxSessionLifespan: 7 * 24 * 60 * 60,
    },
  },
  // Built-in rate limit on admin login / forgot-password (defaults: 5 requests per 5 min per email+path+IP).
  rateLimit: { enabled: true },
  // Admin panel path or absolute URL (own subdomain in staging/prod). Blank = /admin.
  url: env('ADMIN_URL', '') || '/admin',
  apiToken: {
    salt: env('API_TOKEN_SALT')!,
  },
  transfer: {
    token: {
      salt: env('TRANSFER_TOKEN_SALT')!,
    },
  },
  secrets: {
    encryptionKey: env('ENCRYPTION_KEY')!,
  },
  // cms M2.8: lightweight preview served by this CMS (src/api/preview). The handler runs inside the logged-in admin session and
  // returns a 5-minute signed URL; PUBLIC_URL unset = same-origin relative URL. A separate PUBLIC_URL host is added to the admin frame-src.
  preview: {
    enabled: true,
    config: {
      ...(env('PUBLIC_URL', '') ? { allowedOrigins: [new URL(env('PUBLIC_URL')!).origin] } : {}),
      async handler(uid: string, { documentId, locale, status }: { documentId: string; locale?: string; status?: string }) {
        const type = typeOfUid(uid);
        if (!type) return null; // no preview for this type
        const token = signToken(env('ADMIN_JWT_SECRET')!, { t: type, d: documentId, l: locale || 'ar', s: status || 'draft' });
        const base = (env('PUBLIC_URL', '') || '').replace(/\/+$/, '');
        return `${base}/api/preview/${type}/${documentId}?token=${token}`;
      },
    },
  },
  flags: {
    nps: env.bool('FLAG_NPS', true),
    promoteEE: env.bool('FLAG_PROMOTE_EE', false), // hide paid (⚡) EE upsell menus; CE can't use them
    docLinks: env.bool('FLAG_DOC_LINKS', true),
  },
});

export default config;
