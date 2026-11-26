import type { Core } from '@strapi/strapi';
import { syncVisibility } from '../src/utils/publish-rules';

const config = ({
  env,
}: Core.Config.Shared.ConfigParams): Core.Config.Server & {
  productionSiteUrl: string;
  productionBusinessSiteUrl: string;
} => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // Public base URL of the CMS (used in emails such as password reset). Blank = derived from host/port.
  url: env('PUBLIC_URL', ''),
  // true behind a TLS-terminating proxy (staging/prod): trusts X-Forwarded-Proto so admin cookies get the secure flag.
  // Base URL of the public motmaina site (cms F19, LP-59): SEO canonical / og:url of Blog and News. Empty = both stay empty.
  productionSiteUrl: env('PRODUCTION_SITE_URL', ''),
  // Base URL of the public business site (TF-1916): SEO canonical / og:url of News linked to motmaina_business.
  // Default is the production host from TF-1915; override for staging if needed.
  productionBusinessSiteUrl: env('PRODUCTION_BUSINESS_SITE_URL', 'https://business.motmaina.com'),
  proxy: env.bool('SERVER_PROXY', false),
  app: {
    keys: env.array('APP_KEYS')!,
  },
  // cms M3.12: hourly scheduled -> live flip of the `visibility` list column (hiding itself is date based, not cron based)
  cron: {
    enabled: true,
    tasks: {
      syncVisibility: { task: ({ strapi }: { strapi: Core.Strapi }) => syncVisibility(strapi), options: { rule: '0 0 * * * *' } },
    },
  },
  webhooks: {
    populateRelations: env.bool('WEBHOOKS_POPULATE_RELATIONS', false),
  },
});

export default config;
