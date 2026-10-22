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

## Docker

```bash
cp .env.example .env     # fill in; DATABASE_PASSWORD is also the MySQL root password
docker build .           # production image (multi-stage, non-root `node`)
docker compose up -d     # MySQL 8.4 + Strapi -> http://localhost:1337/admin (health: /_health)
docker compose down      # keeps volumes (mysql-data, uploads); add -v to wipe
```

- Compose overrides `HOST`, `PORT`, `DATABASE_HOST/PORT/USERNAME` for the container network; the `.env` values (e.g. `127.0.0.1`) are for `npm run develop`. The compose app DB user is `cms`; `DATABASE_USERNAME=root` in `.env` is fine for host-side dev only.
- MySQL runs utf8mb4 / utf8mb4_unicode_ci and is published on host port `MYSQL_HOST_PORT` (default 3308); Strapi on `STRAPI_HOST_PORT` (default 1337).
- `docker/mysql-init/*.sql` runs only on first init of the volume: creates empty `legacy_drt` and `legacy_mtm` (import staging, cms M4.1) and grants `cms` on them.
- Image tag convention for deploy (cms M1.3), mirroring backend: `ghcr.io/<owner>/cms:<env>-<sha>` and `:<env>-latest`, linux/amd64.

## Env keys

`HOST`, `PORT`, `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`,
`DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`.
Optional: `DATABASE_POOL_MIN`, `DATABASE_POOL_MAX`, `MYSQL_HOST_PORT`, `STRAPI_HOST_PORT` (compose only).

Never commit `.env`.
