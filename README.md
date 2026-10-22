# cms

Strapi 5 (Community Edition, TypeScript) CMS for motmaina and dr_tariq content. Own MySQL 8 database (`utf8mb4_unicode_ci`).
The NestJS backend is the only consumer. Plan: `motmaina/docs/strapi-cms-integration/plan-strapi-cms-20261022.md`.

## Run locally

Requires Node 22 (`.nvmrc`; Strapi supports 20-24) and a MySQL 8 database created with `utf8mb4_unicode_ci`.

```bash
nvm use
cp .env.example .env     # fill in every value
npm install
npm run develop          # http://localhost:1337/admin
npm run build            # production admin build
```

Generate secrets (APP_KEYS = 4 comma-separated values) with `openssl rand -base64 16`.

## Env keys

`HOST`, `PORT`, `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`,
`DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`.
Optional: `DATABASE_POOL_MIN`, `DATABASE_POOL_MAX`.

Never commit `.env`.
