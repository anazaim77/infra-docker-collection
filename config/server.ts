import type { Core } from '@strapi/strapi';

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Server => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // Public base URL of the CMS (used in emails such as password reset). Blank = derived from host/port.
  url: env('PUBLIC_URL', ''),
  // true behind a TLS-terminating proxy (staging/prod): trusts X-Forwarded-Proto so admin cookies get the secure flag.
  proxy: env.bool('SERVER_PROXY', false),
  app: {
    keys: env.array('APP_KEYS')!,
  },
  webhooks: {
    populateRelations: env.bool('WEBHOOKS_POPULATE_RELATIONS', false),
  },
});

export default config;
