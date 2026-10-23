import type { Core } from '@strapi/strapi';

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
  flags: {
    nps: env.bool('FLAG_NPS', true),
    promoteEE: env.bool('FLAG_PROMOTE_EE', true),
    docLinks: env.bool('FLAG_DOC_LINKS', true),
  },
});

export default config;
