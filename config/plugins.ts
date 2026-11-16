import type { Core } from '@strapi/strapi';
import { scrub } from '../src/utils/sentry-scrub';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/csv',
];

const deniedTypes = [
  'image/svg+xml',
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

// Empty-string env values (keys left blank in .env) count as "not set".
const val = (v?: string) => (v && v.trim() ? v.trim() : undefined);

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => {
  const bucket = val(env('UPLOAD_S3_BUCKET'));
  const accessKeyId = val(env('UPLOAD_S3_ACCESS_KEY_ID'));
  const secretAccessKey = val(env('UPLOAD_S3_SECRET_ACCESS_KEY'));
  const smtpHost = val(env('SMTP_HOST'));
  const smtpUser = val(env('SMTP_USERNAME'));
  const s3 =
    bucket && accessKeyId && secretAccessKey ? { bucket, accessKeyId, secretAccessKey } : undefined;
  return {
    // Audit trail (cms M2.7): content create/update/delete/publish/unpublish, media, users, admin login/logout.
    // Retention is OFF: logs are kept forever. To switch on later, set deletion to
    // { enabled: true, frequency: 'logAge', options: { value: 365, interval: 'day' } } (or 'logCount') and redeploy.
    // AUDIT_LOGS_ENABLED=false turns it off for one process; the import runner does that to avoid one row per imported doc.
    'audit-logs': {
      enabled: true,
      config: {
        enabled: env.bool('AUDIT_LOGS_ENABLED', true),
        deletion: { enabled: false },
        redactedValues: ['password', 'token', 'jwt', 'authorization', 'cookie', 'session', 'secret', 'key', 'private'],
      },
    },
    // SEO fields on Blog and News (cms F9, LP-47): community plugin, adds the SEO panel to the edit view. It hard-codes the component
    // uid `shared.seo` (project copy in src/components/shared; Site uses `shared.site-seo`). Filling is done by src/utils/seo-fill.ts.
    seo: { enabled: true },
    // Arabic admin face: same files as the console (html[lang|="ar"] in resources/css/filament/admin/theme.css).
    // Faces are loaded in src/admin/app.tsx; this only names the stack the plugin applies on an RTL interface.
    rtl: {
      enabled: true,
      config: { fontFamily: '"Ping AR+LT", "Segoe UI", system-ui, sans-serif' },
    },
    // Error reporting (server-side only). Empty SENTRY_DSN = plugin stays off (it logs one info line).
    sentry: {
      enabled: true,
      config: {
        dsn: val(env('SENTRY_DSN')) ?? null,
        sendMetadata: true,
        init: { environment: val(env('SENTRY_ENVIRONMENT')) ?? env('NODE_ENV', 'development'), beforeSend: scrub },
      },
    },
    // SMTP via nodemailer. With SMTP_HOST empty nothing is sent (jsonTransport discards the mail) instead of
    // the sendmail default, which warns at startup and cannot work in containers.
    email: {
      config: {
        provider: 'nodemailer',
        providerOptions: smtpHost
          ? {
              host: smtpHost,
              port: env.int('SMTP_PORT', 587),
              secure: env.bool('SMTP_SECURE', false),
              auth: smtpUser ? { user: smtpUser, pass: env('SMTP_PASSWORD') } : undefined,
            }
          : { jsonTransport: true },
        settings: {
          defaultFrom: val(env('SMTP_FROM')) ?? 'no-reply@localhost',
          defaultReplyTo:
            val(env('SMTP_REPLY_TO')) ?? val(env('SMTP_FROM')) ?? 'no-reply@localhost',
        },
      },
    },
    // Uploads go to an S3-compatible bucket (Alibaba OSS) when UPLOAD_S3_BUCKET + keys are set;
    // otherwise the default local provider is used (public/uploads), so Strapi starts without cloud credentials.
    // ponytail: no partial-config check beyond bucket+keys; a wrong endpoint fails at first upload.
    upload: {
      config: {
        ...(s3
          ? {
              provider: 'aws-s3',
              providerOptions: {
                baseUrl: val(env('UPLOAD_CDN_URL')),
                rootPath: val(env('UPLOAD_ROOT_PATH')) ?? 'cms',
                s3Options: {
                  credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey },
                  endpoint: val(env('UPLOAD_S3_ENDPOINT')),
                  region: val(env('UPLOAD_S3_REGION')) ?? 'us-east-1',
                  forcePathStyle: env.bool('UPLOAD_S3_FORCE_PATH_STYLE', false),
                  params: { ACL: 'public-read', Bucket: s3.bucket },
                },
              },
            }
          : {}),
        security: {
          allowedTypes: allowedMediaTypes,
          deniedTypes,
        },
      },
    },
  };
};

export default config;
