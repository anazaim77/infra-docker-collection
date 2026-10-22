import type { Core } from '@strapi/strapi';

// MySQL 8 only (utf8mb4_unicode_ci), env-driven. ponytail: no postgres/sqlite branches; add if ever needed.
const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Database => ({
  connection: {
    client: 'mysql',
    connection: {
      host: env('DATABASE_HOST', '127.0.0.1'),
      port: env.int('DATABASE_PORT', 3306),
      database: env('DATABASE_NAME', ''),
      user: env('DATABASE_USERNAME', ''),
      password: env('DATABASE_PASSWORD', ''),
      charset: 'utf8mb4',
      // TLS for managed DBs (TiDB Cloud requires it); verifies the server cert against Node's CA store.
      ssl: env.bool('DATABASE_SSL', false) ? { rejectUnauthorized: true } : undefined,
    },
    pool: { min: env.int('DATABASE_POOL_MIN', 2), max: env.int('DATABASE_POOL_MAX', 10) },
  },
});

export default config;
