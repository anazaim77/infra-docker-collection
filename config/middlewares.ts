import type { Core } from '@strapi/strapi';

// Host (with port) of a URL env value, or nothing when unset/invalid.
const hostOf = (url?: string) => {
  try {
    return url?.trim() ? new URL(url).host : undefined;
  } catch {
    return undefined;
  }
};

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Middlewares => {
  // Media served from the CDN (and the bucket endpoint, if different) must be allowed in the admin.
  const mediaHosts = [hostOf(env('UPLOAD_CDN_URL')), hostOf(env('UPLOAD_S3_ENDPOINT'))].filter(
    (h): h is string => !!h
  );
  return [
    'strapi::logger',
    'strapi::errors',
    {
      name: 'strapi::security',
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            'connect-src': ["'self'", 'https:'],
            // https: = editor preview of external images in pasted legacy HTML (e.g. Google Docs hosts); img only
            'img-src': ["'self'", 'data:', 'blob:', 'https:', 'market-assets.strapi.io', ...mediaHosts],
            'media-src': ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', ...mediaHosts],
            // CKEditor media preview (YouTube / Vimeo embeds)
            'frame-src': [
              "'self'",
              'https://www.youtube.com',
              'https://www.youtube-nocookie.com',
              'https://player.vimeo.com',
            ],
          },
        },
      },
    },
    'strapi::cors',
    'strapi::poweredBy',
    'strapi::query',
    'strapi::body', // default jsonLimit kept: base64 images are extracted at import (plan 5.1)
    'global::scheduled-visibility', // cms M3.12: hides records with a future published_date from the Content API
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};

export default config;
