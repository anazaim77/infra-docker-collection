# Motmaina CMS - agent notes

- Stack: Strapi 5.59 CE, TypeScript, MySQL 8 (`utf8mb4_unicode_ci`), Node 22, npm.
- Conventions: kebab-case API IDs, snake_case `collectionName`, camelCase fields. Legacy id fields: admin-hidden, not `private`.
- Writes to Strapi go through `strapi.documents()` only (no SQL into Strapi tables). Never `populate=*`.
- Commands: `npm run develop`, `npm run build`, `npm run start`.
- Config is env-only (`config/database.ts`); see `.env.example`.
- Never commit secrets, `.env`, `sources/` CSVs or the technical-doc HTML.
- Plan and tasks: `motmaina/docs/strapi-cms-integration/`.
