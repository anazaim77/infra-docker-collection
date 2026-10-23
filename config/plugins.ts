import type { Core } from '@strapi/strapi';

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
  const s3 =
    bucket && accessKeyId && secretAccessKey ? { bucket, accessKeyId, secretAccessKey } : undefined;
  return {
    'users-permissions': {
      config: {
        jwtManagement: 'refresh',
        sessions: {
          httpOnly: true,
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
