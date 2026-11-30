# Motmaina CMS

CMS for motmaina, motmaina_business and dr_tariq content, built on Strapi 5 (Community Edition, TypeScript).
The NestJS backend is the only consumer.

## Quick start (Docker)

Requires Docker with Compose. Runs MySQL 8.4 + Strapi locally; no Node or MySQL install needed.

```bash
cp .env.example .env              # then fill the Strapi secrets (see "Env keys")
docker compose up -d --build      # first run builds the image (a few minutes)
```

Open **http://localhost:1337/admin**. On first start Strapi asks you to register the first admin (becomes Super Admin).

| What | URL / address |
|---|---|
| Admin panel | http://localhost:1337/admin |
| REST API | http://localhost:1337/api/... (needs the read-only API token; anonymous calls get 401) |
| Health check | http://localhost:1337/_health (204 = up) |
| MySQL (from host) | `127.0.0.1:3308`, user `cms` / `root`, password `cms-local`, database `cms` |

Common commands:

```bash
docker compose ps                 # status (both services should be "healthy")
docker compose logs -f strapi     # Strapi logs
docker compose down               # stop, keep data
docker compose down -v            # stop and wipe data (DB + uploads) -> register admin again
docker compose up -d --build      # rebuild after code changes
```

Notes:
- Compose is self-contained: it ignores the `DATABASE_*` values in `.env` and always uses its own MySQL (`cms` database, utf8mb4_unicode_ci). The `.env` is only used for the Strapi secrets.
- Ports: change with `STRAPI_HOST_PORT` (default 1337) and `MYSQL_HOST_PORT` (default 3308) in `.env`. MySQL is bound to localhost only.
- Local DB password defaults to `cms-local` (dev only); override with `LOCAL_DB_PASSWORD`.
- `docker/mysql-init/*.sql` runs only when the MySQL volume is first created: it adds empty `legacy_drt` and `legacy_mtm` schemas for the content import (cms M4.1).
- Uploads are stored in the `uploads` volume until the `UPLOAD_S3_*` keys are filled (cms M2.2); objects are public-read under `<bucket>/cms/`.
- Responsive friendly upload is switched OFF once at first boot (cms M2.9, `src/utils/upload-settings.ts`): one image = one file, plus Strapi's admin `thumbnail_*` (always made). Settings -> Media Library can turn it back on; that choice is kept across restarts. The importer uploads through the same service, so it follows the setting.

## Legacy staging DBs (import development, cms M4)

Local-only MySQL with the legacy schema, filled from the CSV exports, for building the importer (cms M4.2+). The real migration reads the live legacy DBs through the same two env URLs.

```bash
MYSQL_HOST_PORT=3311 docker compose -p cms-import up -d mysql     # isolated project, mysql only; never `down -v` outside -p cms-import
# in .env (see .env.example):
# LEGACY_MTM_DATABASE_URL=mysql://root:<LOCAL_DB_PASSWORD>@127.0.0.1:3311/legacy_mtm
# LEGACY_DRT_DATABASE_URL=mysql://root:<LOCAL_DB_PASSWORD>@127.0.0.1:3311/legacy_drt
node --env-file=.env scripts/import/stage-csv.mjs mtm <motmaina-csv-dir> <DDL_motmaina_web.sql>
node --env-file=.env scripts/import/stage-csv.mjs drt <dr_tariq-csv-dir> <DDL_dr_tariq.sql>
```

- Drops and recreates each table found as a CSV from the legacy DDL, loads it, prints per-table CSV record vs DB row counts (non-zero exit on mismatch). Re-runnable.
- `website_settings` credential columns (`SMTP_Email`, `SMTP_Password`, `SMS_Details`, `app_api_token`, `Google_tag`, `GTag_manager`) are never loaded (NULL, or empty when NOT NULL).
- The `cms` database in the same container is reserved for the import target (a Strapi pointed at it). CSVs and DDL stay outside the repo.

## Import runner (cms M4.2+)

Legacy MySQL (read-only, `LEGACY_*_DATABASE_URL`) -> Strapi, writes only through `strapi.documents()`. Run from the repo root; point the Strapi side at the import target by overriding `DATABASE_*` for the process (never the dev/TiDB DB):

```bash
DATABASE_HOST=127.0.0.1 DATABASE_PORT=3311 DATABASE_NAME=cms DATABASE_USERNAME=cms DATABASE_PASSWORD=<LOCAL_DB_PASSWORD> DATABASE_SSL=false \
  node --env-file=.env scripts/import/run.mjs [--only site,blog-category,...] [--site motmaina|dr_tariq]
```

- Prints a per-table report (`<site>.<legacy table>`: source_rows, created, updated, skipped, missing_files, rewritten_images, unknown_html_tags). Re-running only updates.
- Structure: `run.mjs` (boot + loop), `lib.mjs` (report, read-only source, `upsert`), `importers/*.mjs` registered in `importers/index.mjs` in plan order. New importer = `{ name, sites?, run(ctx) }`.
- HTML images (cms M4.3, `scripts/import/html.mjs`): importers call `rewriteHtml(ctx, html, { table, folder, legacyId })` on every rich-text field before `upsert`. `<img src="data:image/...">` is decoded, SHA-256 hashed and uploaded once (Strapi upload service) into the Media Library folder `folder` (e.g. `blog` -> bucket prefix `cms/blog/`); only the `src` value is replaced. Dedupe key = folder + hash, stored as the file name `<sha256>.<ext>`, so a re-run uploads 0 files. Relative / legacy-host `src` are fetched from `LEGACY_MTM_FILES_BASE_URL` / `LEGACY_DRT_FILES_BASE_URL` (see `.env.example`); no base URL or a failed fetch keeps the `src` and counts `missing_files` (details in the `MISSING FILES` line of the report). Extra counters: `uploaded_files`; unknown tags per name in `UNKNOWN TAGS`. `ctx.fetchFile(site, src)` overrides the fetcher (M4.5 reuses `fetchLegacyFile`).
- Media files (cms M4.5, `scripts/import/media.mjs`): every image column is fetched from the legacy server (`LEGACY_MTM_FILES_BASE_URL=https://motmaina.com/`, `LEGACY_DRT_FILES_BASE_URL=https://tariqalhabib.sa/`, site root; folder per column in `LEGACY_DIR`, e.g. `content/news/<file>`), uploaded once into the type's Media Library folder (same dedupe as above) and linked by file id in `upsert`. Fetcher: 4 parallel, 30 s timeout, 2 retries on network/5xx, `text/*` answers rejected. A missing file leaves the field untouched, the record is still imported and the file is listed under `MISSING FILES` (site, table, legacy id, column, filename, url); `MEDIA PER COLUMN` prints attached/missing per `site.table.column`. Re-run: 0 new uploads.
- Content types (cms M4.4): `book`, `video-program`, `video-episode`, `video-category`, `consultation-library`, `consultation-library-category`, `blog`, `news-item`, `page` (+ Terms page per site), `banner`, `album`, `achievement`, in plan order (dr_tariq `aboutus` -> page with code `about`: Content -> `content`, Vision / Mission / Message -> `sections`, Picture -> `image`; `ui-string` / `about` types and `excerpt` were removed in cms M3.10, UI labels live in the web clients' i18n). Rules: `public_id` motmaina = legacy id, dr_tariq = 100000 + legacy id (explicit values win over the M3.6 middleware); legacy slug as-is, generated by the middleware only when legacy has none; legacy `Status = 1` is published (all locales), other rows stay draft (a re-import unpublishes them, and removes an `en` row whose source translation became empty); lookups (blog / news / video / consultation categories, publisher) are always published; tables without a status column (dr_tariq `aboutus`, Terms page) stay draft and are listed under `LOSSY / SKIPPED VALUES` (cms M3.12); `Order_In_List` -> `sort_order`; `en` row only when a `*_en` field has real content; relations are written on every locale row. Values that cannot be imported faithfully are listed per legacy id under `LOSSY / SKIPPED VALUES` in the report. Banner `image` is required (cms F6): a slide with no image, or whose file cannot be fetched, is skipped and listed there.
- FAQ (cms M3.11): `structured_data` is gone; blog and news-item have repeatable `faq_items` (`shared.faq-item`: `question`, `answer`). The importer parses legacy `Schema` (also FAQPage nodes inside `@graph`); non-FAQ nodes, invalid JSON and incomplete entries are listed under `LOSSY / SKIPPED VALUES`. Counter `faq_items` per table in the report.
- Library split (cms M3.9): dr_tariq `library` / `library_lessons` / `library_categories` -> `video-program` / `video-episode` / `video-category` (dr_tariq only); motmaina `library` / `library_categories` -> `consultation-library` / `consultation-library-category` (motmaina only; legacy `Thumbnail` and `Section_ID` are not carried). Roles pick the new types up on boot like every `api::*` type.
- Legacy date (cms M3.8): the legacy `TimeStamp` / `Date` / `created_at` goes to the `published_date` field (datetime, editable) of every dated type; `createdAt` / `updatedAt` / `publishedAt` are never overwritten. A Document Service middleware fills an empty `published_date` on first publish.
- Scheduled publishing (cms M3.12): the Content API (global middleware `global::scheduled-visibility`) hides published records whose `published_date` is in the future from `find` / `findOne` (null date = live; `?status=draft` is not filtered) and shows them once the date passes, no republish needed. Read-only `visibility` (`scheduled` / `live`, list column of every dated type) is set from `published_date` on every write and flipped hourly by a cron (`config/server.ts`, also run on boot; Query Engine, only that derived column).
- Tags (cms M3.13): `tags` on blog and news-item is a many-to-many relation to the `tag` type (`name` unique, case/diacritic-insensitive; not localized, no draft & publish). Editors pick existing tags in the relation picker (search) and create new ones in the Tag menu; Editor/Author can create, only Super Admin deletes (`SUPER_DELETE` in `src/utils/roles.ts`). Importer (`scripts/import/tags.mjs`) splits legacy `Tags` on `,` `،` `;`, trims, dedupes, creates each Tag once and links it; empty tokens/over-long tags go to `LOSSY / SKIPPED VALUES`. Content API: `populate[tags][fields][0]=name`.
- Authors (cms F10, LP-49): `author` collection (`name` required + unique, optional `link` http/https; no draft & publish, not localized; Editor/Author can create, only Super Admin deletes). Blog, news-item, consultation-library and video-program get the relation `author_ref` (admin label "Author", many-to-one); blog and news-item also `reviewers` (many-to-many to Author). The old string `author` stays in the schema (nothing dropped, no migration) and is hidden in the edit form; the importer writes both (find-or-create Author by trimmed name, case-insensitive) so a re-import stays consistent. Backfill existing documents: `node scripts/map-authors.mjs` (dry run, prints counts) then `--apply` (needs the usual `DATABASE_*` env; `--allow-remote` for a remote DB). It links the draft of every locale through `strapi.documents().update()` and the published version by re-publishing that locale, except documents whose draft has unpublished edits (listed as `pending_manual`: publish them in the admin). Idempotent. The backend returns `author` (relation name, else the string), `author_link`, `reviewers` in blog/news detail.
- Page codes (cms F11, LP-52 stage 1): every Page gets a `code` (stage 2 will make it required). Default for a page without one: motmaina `String(legacy_motmaina_id)`; dr_tariq the fixed map `scripts/import/page-codes.dr_tariq.json` (legacy id -> code; `about` is taken, `code` is unique across sites). The importer (`scripts/import/importers/page.mjs`) writes legacy code, else the default, keeps an existing code and never blanks one, so a re-import preserves them. Backfill of existing documents: `scripts/backfill-page-codes.mjs` (dry run by default, `--apply` writes; needs the usual `DATABASE_*` env, `--allow-remote` for a remote DB). It never overwrites a non-empty code, skips and lists documents with no usable id/map entry, a conflicting code or a code already used by another document (exit 1), writes only through `strapi.documents()` (`update()` sets `code` on the drafts, Strapi syncs the non-localized field across locales; each locale that has a published version is re-published; a draft-only document gets it on the draft only). A locale whose draft has unpublished edits is not re-published (it would publish those edits): listed as `pending_manual`, publish it in the admin. Idempotent. Verify: `scripts/list-pages-without-code.mjs` lists page documents with a missing code on any version per site and exits 1 while any exist (gate for F12).
  - Code is mandatory (cms F12, LP-52 stage 2): `schema.json` has `code` `required: true` (still `unique`, not localized; `minLength` 1 because Strapi accepts an empty string as present; Strapi 5 enforces it on publish, drafts may stay incomplete), so a page cannot be saved or published without one, and the importer cannot create a page it has no code for (legacy code, motmaina legacy id, or the dr_tariq map entry; add a map entry first for a new dr_tariq page). Picking a value in the admin: short lowercase ASCII slug of what the page is (`privacy-policy`, `about`), stable once the web clients look it up (never rename a live page's code), unique across both sites (a `both` page or a same-named page on the other site needs a different code, e.g. suffix `-dr_tariq`). Pages imported from motmaina without a legacy code use their legacy id as the code (`5`). Proof on a live DB: `node scripts/verify-page-code-required.mjs` (creates and deletes its own throwaway pages).
  - Runbook (staging, same way `stg-migrate.yml` runs the importer; deploy first so the image has the scripts): `docker exec -w /app motmaina-cms-stg node scripts/list-pages-without-code.mjs --allow-remote` (before: exit 1, expected 49 motmaina + 9 dr_tariq documents), then `docker exec -w /app motmaina-cms-stg node scripts/backfill-page-codes.mjs --allow-remote` (dry run: expect motmaina `would_update=49`, dr_tariq `would_update=9`, skipped 0, pending_manual 0), then the same with `--apply`, run it once more (all `updated=0`), and finally the verify script again (exit 0). Production: same commands, Fajar runs them.
  - Rollback: the codes it set are exactly `String(legacy_motmaina_id)` / the map values on documents that had none; to clear them, list those documents with the dry-run output saved before `--apply` and `documents('api::page.page').update({ documentId, locale, data: { code: null } })` + `publish()` per locale in a one-off script (no schema change, nothing else was touched).
- Site as enumeration (cms M6.2, history: replaced by the relation `sites`, see "Sites relation"): every content type had a required enumeration `site` (`motmaina` / `dr_tariq`, not localized, one entry = one site) instead of the old many-to-many relation `sites` to the Site collection (which stays, for settings and contacts). Admin filter and form show a dropdown; Content API filter is `filters[site][$eq]=motmaina`; importers write `site: code` and look rows up by it. The backend must switch to `filters[site][$eq]` in the same release (the old `filters[sites][code]` now fails).
  - Value `both` (cms F13, LP-54) was removed again in the cms F14 follow-up (it was only ever used in a local DB, never on staging or production): the enumeration is `motmaina` / `dr_tariq` again, the schema column is `varchar(255)` so no data migration is needed. An entry shared by several sites is expressed only by the relation `sites` (below).
  - Data carry-over: `database/migrations/2026.11.04T00.00.00.site-enum-backfill.js` (a Strapi user migration, not a bootstrap step: migrations run BEFORE the schema sync, and the sync drops the old `<table>_sites_lnk` link tables, so a bootstrap step would find them gone). It adds the `site` column, fills it from `<table>_sites_lnk` joined to `sites.code` (matched per document, so every locale row gets it), only where `site` is NULL, and copies each link table to `bak_m62_<table>_sites_lnk` before the sync drops it (the backup tables are untracked by Strapi and stay until you drop them by hand). Idempotent (runs once, skips tables without a link table, so a fresh DB is a no-op; a re-run leaves set values alone). Rows without a link stay NULL and are logged (`[m6.2]`); the admin then requires choosing a site on the next save. Staging/prod: deploy CMS and backend together; between the CMS boot and the backend release the old backend filter fails, so release back-to-back.
  - Safety: the migration aborts the boot (before the schema sync) if a link table has an unexpected shape, if a backup copy does not have the same row count as its source, or if a row with a site link stays NULL after the backfill.
  - Runbook (staging/prod): (1) snapshot the DB; (2) stop the old CMS container so two versions never run on the same DB; (3) pre-check, rows that will have no site: `select count(*) from blogs b where not exists (select 1 from blogs_sites_lnk l join blogs b2 on b2.id = l.blog_id where b2.document_id = b.document_id)` (repeat per table; such rows stay NULL and the admin asks for a site on next save); (4) boot the new CMS, look for `[m6.2]` lines in the log; (5) release the backend in the same window (until then the backend filter `filters[sites][code]` is rejected on the 15 changed content types).
  - Rollback: deploy the old CMS (it recreates the empty `<t>_sites_lnk` tables), then `insert into <t>_sites_lnk (<fk>, site_id, site_ord) select <fk>, site_id, site_ord from bak_m62_<t>_sites_lnk` per table (`<fk>` = singular type name + `_id`, e.g. `blog_id`). A link table that survived the sync (e.g. `blogs_sites_lnk`, `banners_sites_lnk`, which Strapi may not track) still holds its rows and has no unique index: run `delete from <t>_sites_lnk` on it BEFORE the insert, or every row is duplicated. The `bak_m62_*` tables stay until dropped by hand. Rolling forward again later: the migration record already exists, so the backfill does not re-run; if the old CMS dropped the `site` column its values are gone, re-run the backfill `update` from the migration file by hand.
- Sites relation (cms F14, LP-54): the only site field of the 15 content types (achievement, album, banner, blog, blog-category, book, consultation-library, consultation-library-category, news-category, news-item, page, publisher, video-category, video-episode, video-program) is the many-to-many relation `sites` to the Site collection (not localized, admin label "Sites", searchable picker; link tables `<table>_sites_lnk`). Any number of sites can share an entry. There is NO `site` attribute any more (it was an enumeration; M6.2 and the sections above describe that history) and no `both` value. `sites` is `required: true` (cms F14 follow-up 4: admin shows the asterisk). `src/utils/site-sync.ts` (Document Service middleware on the 15 types) keeps one rule: an entry needs at least one site (a create without sites, or an update that leaves none, is rejected: "Choose at least one site", draft or not; it runs before Strapi's own check, so editors never see Strapi's "sites must be defined." for these cases). An update that creates a new locale row without `sites` (the importer's `en` row) gets the sites of the document's existing row. Importers write `sites` (connect only) and look entries up by the `sites` relation (`onSite` in `scripts/import/lib.mjs`). Backend: `filters[sites][code][$eq]=<X-Site>` only. Admin list column: each editor's browser remembers its own column choice (localStorage `STRAPI_LIST_VIEW_DISPLAYED_HEADERS:<uid>`); press "Reset" in the list's view settings (gear) once after the deploy to see Sites.
  - Sites dropdown (cms F14 follow-up): the built-in Filters entry for the relation `Sites` is a free text input (Strapi picks the widget from the attribute type), so `src/admin/site-filter.tsx` adds a multi-select next to the Filters button on the 15 types (list-view `actions` injection zone, registered in `src/admin/app.tsx`): one option per Site code (label = Site name, de-duplicated by `code` because each Site has an ar and an en row; `code` is the only unique field, names may repeat), fetched at runtime (a new Site needs no dropdown code), no "All sites" option (nothing selected = no filter), several selected = entries on ANY of them (OR). One site writes the same URL filter as the built-in one (`filters[$and][n][sites][code][$eq]=<code>`), several write `filters[$and][n][sites][code][$in][0]=<a>&...[$in][1]=<b>`; the selection is read back from the URL. Only `{code:{$eq}}` / `{code:{$in}}` entries are the dropdown's own: a `{name}` filter (the built-in Filters free-text chip, or an old URL / saved filter from before this change) is kept (ANDed) like any other foreign `sites` filter. `src/admin/site-types.ts` is a copy of `SITE_TYPES` (a unit test fails on drift).
  - Automatic data migration (deploy is enough, nothing to run by hand): Strapi runs `database/migrations/2026.11.14T00.00.00.site-to-sites-backup.js` BEFORE the schema sync, which then drops the `site` column and creates the link tables. The migration copies `(row_id, document_id, locale, published, site)` of every row with a `site` into `bak_f14_site_<table>` and aborts the boot if a copy is incomplete. After the sync, the bootstrap step `restoreSiteLinks` (`src/utils/site-links.ts`) inserts the links in the format Strapi writes itself: one link row per document row (draft AND published, every locale; rows are matched by document_id + locale + published), pointing to the Site row of the same locale, `site_ord` 1 (2 for the second site of a legacy `both`). `motmaina` -> [motmaina], `dr_tariq` -> [dr_tariq], legacy `both` -> both sites, NULL / unknown -> no link from the backup, then the default rule below. It is additive and idempotent (`insert ignore`, existing links are never changed or removed, a second boot inserts nothing, no backup tables = nothing to do) and runs in one transaction per table; the log says `[f14] <table>: N site links restored`. A value that is none of the three stays only in the backup (warning `[f14]` at migration time). A fresh database has no `site` column: no backup, nothing to do. Note: published rows are restored from their OWN `site` value (not copied from the draft); they are equal on staging and production.
  - Deploy order: snapshot the DB (staging: before the first deploy of this version) -> deploy the CMS (migration + sync + links happen at boot; check the log for `[f14]` and errors) -> verify (below) -> deploy the backend (it filters by `sites` only, so it must come after the CMS: before the links exist every list would be empty).
  - Verify (per table, example `blogs`; every row of the result must be equal): `select b.site, count(*) from bak_f14_site_blogs b group by b.site;` against `select s.code, count(*) from blogs_sites_lnk l join blogs t on t.id = l.blog_id join sites s on s.id = l.site_id where t.locale = s.locale group by s.code;` (each backup row gives one link row, a `both` row two). Links without a backup row are entries an editor linked after the deploy. Missing links: `select count(*) from bak_f14_site_blogs b where b.site in ('motmaina','dr_tariq','both') and not exists (select 1 from blogs t join blogs_sites_lnk l on l.blog_id = t.id where t.document_id = b.document_id and t.locale <=> b.locale and (t.published_at is not null) = (b.published = 1))` must be 0. API: `GET /api/blogs?filters[sites][code][$eq]=dr_tariq` against the legacy counts.
  - Rollback: the `bak_f14_site_<table>` tables are never dropped by code. Restore the DB snapshot, or deploy the previous CMS image (it re-adds the `site` column empty) and run per table `update <t> x join bak_f14_site_<t> b on b.row_id = x.id set x.site = b.site` (`both` is not a value of the old enumeration: map it to NULL or one site by hand). The link tables stay and do no harm.
  - `sites` required (cms F14 follow-up 4), facts for Strapi 5.59 (`api.documents.strictRelations: true` in `config/api.ts`): a required relation is enforced ONLY on non-draft writes (publish, create/update with `status: 'published'`); saving a draft never checks it (core and the admin form both skip `required` for drafts). The admin form shows the asterisk and, on Publish, the required error when no site is picked; the middleware above is stricter and also blocks drafts. A publish of a draft without any link is refused by core with `sites must be defined.` (only reachable for legacy rows without a link; the backfill below prevents them). Link rows inserted by SQL are not validated. Proof: `npm run e2e:sites-required` (throwaway DB `f9v_sitesreq_*` in the local container `cms-import-mysql-1`; root password read from the container env, no extra env needed).
  - Backfill of rows without a site (cms F14 follow-up 4; DEFAULTS CHOSEN, Fajar to confirm): `restoreSiteLinks` runs on EVERY boot and, after the restore from the backup, gives each row that still has no link (old `site` NULL, unknown value, or no backup at all) one site (its own locale, else `ar`): `video-category` / `video-episode` / `video-program` -> dr_tariq; `consultation-library` / `consultation-library-category` -> motmaina; every other type: only a `legacy_dr_tariq_id` -> dr_tariq, a `legacy_motmaina_id` (alone or with the other) -> motmaina, no legacy id -> motmaina (default X-Site). Additive and idempotent (`insert ignore`, never changes an existing link, linked rows are untouched, a second boot does nothing); the log says `[f14] <table>: rows without a site defaulted: N x <site> (<rule>)`. It works on a DB where the migration already ran and on a deploy where the backup tables are created in the same boot. Verify: rows without a link must be 0 per table, e.g. `select count(*) from blogs t where not exists (select 1 from blogs_sites_lnk l where l.blog_id = t.id)` (repeat for the 15 tables, link table `<table>_sites_lnk`, fk = singular type name + `_id`).
  - Rollback note: the rollback update restores the ORIGINAL `site` values from `bak_f14_site_<t>`, so rows that were defaulted by the backfill (they have no backup row) return to NULL, as before the migration.
  - Proof (committed, re-runnable): `npm run verify:site-to-sites-migration` builds a throwaway DB `cms_f14_proof_<rand>` in the container `cms-import-mysql-1` (password read from the container env), runs the migration + `restoreSiteLinks` + the rollback update on 15 tables x 15 seeded rows and checks backup counts, link sets, the default rule (NULL and unknown values, both legacy id cases, no backup tables), idempotency and rollback; it drops its DB at the end. Pure mapping: `src/utils/site-links.test.ts` (`npm test`).
  - Cleanup: drop the `bak_f14_site_*` tables (and the older `bak_m62_*`) by hand only after the backend runs on every environment with the sites filter and the editors confirmed the Sites of their entries, at the earliest one release after production. Nothing else is left to clean up.
- Sites in both locales (cms M3.15): Strapi resolves a relation target in the locale of the row being written, even when the relation is `localized: false` (core `getRelationTargetLocale`), so an `en` row can only link a category / publisher that has an `en` row (before cms M6.2 also a site). `src/utils/sites.ts` (boot) still gives every site an `en` row; the importer (`ensureTargetLocale` in `lib.mjs`) copies the `ar` row of any other relation target into `en` (published when the `ar` row is) before it writes an `en` row. Do not call the content-manager publish action on `site` (no draft & publish): core answers HTTP 500 (`publish is not a function`).
- Status sort on TiDB (cms M3.14): Strapi's admin list sort by `status` (`sort=status:ASC`) is a correlated subquery in `ORDER BY`, which TiDB rejects (`Column 'document_id' in field list is ambiguous`, HTTP 500; MySQL is fine). `src/utils/status-sort.ts` rewrites that one expression (same draft / modified / published ranking) to uncorrelated `IN` subqueries at boot. Known remaining limit on TiDB: status sort combined with a filter on a relation field (e.g. Tags) still fails; the UI resets the sort when a filter is added. Drop the file once Strapi core or TiDB fixes it.
- Mini migration (cms M4.9): `--limit N` (or env `LIMIT=N`; default none = full import; empty `LIMIT` = unset; `--limit` without a positive integer value, or a bad `LIMIT`, exits with an error before importing). Lookups stay complete (site, categories of every type, publisher; tags are created per imported row). Main tables import the first N legacy rows by legacy id per site: blog (`news`), news-item (`articles`), book (`services`), video-program and consultation-library (`library`), page (`custome_pages`, plus always dr_tariq ids 2, 4, 8-13 and every motmaina page with a `code`; sections still read the full legacy list), banner (`website_slider`), album, achievement (`counting`). The single-row `about` and Terms pages are always imported. Dependents follow their parents: video-episode = the first N episodes (by legacy id) of each imported program, none of other programs; book -> publisher links, FAQ, tags, sections of imported rows are complete. The report header prints `limit=N`; `source_rows` stays the full legacy count, `created + updated + skipped` is what was imported. Same limit twice = 0 created. Recipe: `node --env-file=.env scripts/import/run.mjs --limit 3` (staging: workflow input `limit`).
- `--check-html`: dry run of the transform over legacy motmaina `news` (`Content_ar/en`), uploads images, creates no documents, fails if a `data:image` survives or an output is >= 1 MB.
- Refuses to run when `DATABASE_SSL` is on (remote DB) unless `--allow-remote`.

## Staging deploy (cms M1.3)

Push to `master` (or run **Deploy CMS Staging** manually) builds `ghcr.io/<owner>/cms` on `[self-hosted, motmaina-Mac-mini]`, then on runner `motmaina-stg-v2` renders `.env` from `.env.staging` with `envsubst` (fails closed on missing required keys), starts `docker/docker-compose.staging.yml` (container `motmaina-cms-stg`, `127.0.0.1:${CMS_HOST_PORT:-1337}`), waits for `/_health` (204), deletes `.env`, and installs the nginx conf. Same pattern as the backend `stg-deployment.yml`. No volumes: DB is external, uploads go to OSS.

### GitHub environment `stg`: secrets

`APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY` (generate each with `openssl rand -base64 32`; `APP_KEYS` = 4 values joined by commas, never reuse dev/prod values),
`DATABASE_HOST`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` (`DATABASE_PORT` optional secret, default 3306),
`UPLOAD_S3_BUCKET`, `UPLOAD_S3_ACCESS_KEY_ID`, `UPLOAD_S3_SECRET_ACCESS_KEY`,
`SMTP_USERNAME`, `SMTP_PASSWORD` (optional),
`STRAPI_ADMIN_EMAIL`, `STRAPI_ADMIN_PASSWORD` (only for the first-admin step),
`LEGACY_MTM_DATABASE_URL`, `LEGACY_DRT_DATABASE_URL` (migration only, `mysql://user:pass@host:3306/db`, read-only user).

### GitHub environment `stg`: variables

Required: `UPLOAD_S3_ENDPOINT`, `PUBLIC_URL` (e.g. `https://cms-stg.motmaina.io`), `ADMIN_URL` (e.g. `https://cms-stg.motmaina.io/admin`).
Optional: `UPLOAD_CDN_URL` (empty = default OSS bucket URL in file URLs), `CMS_HOST_PORT` (default 1337; set it if the host already uses 1337), `DATABASE_SSL` (`true` for TiDB Cloud), `DATABASE_POOL_MIN`/`DATABASE_POOL_MAX`, `UPLOAD_S3_REGION`, `UPLOAD_S3_FORCE_PATH_STYLE`, `UPLOAD_ROOT_PATH` (default `cms`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_REPLY_TO` (empty `SMTP_HOST` = no mail, deploy warns), `LEGACY_MTM_FILES_BASE_URL`, `LEGACY_DRT_FILES_BASE_URL` (migration only).

The CMS DB must exist (MySQL 8 / TiDB, `utf8mb4_unicode_ci`). The first boot on an empty DB creates the schema; if it fails once with `Duplicate key name`, re-run the workflow.

### DNS, TLS, nginx

1. DNS: point `cms-stg.motmaina.io` (placeholder, confirm the subdomain) at the staging host. TLS is assumed to be terminated in front (Cloudflare), like `api-stg`: the nginx conf listens on 80 and forwards `X-Forwarded-Proto`; `SERVER_PROXY=true` makes Strapi trust it (secure admin cookies).
2. The workflow's `reload-nginx` job copies `docker/staging/nginx/cms-stg.motmaina.io.conf` to `/etc/nginx/sites-available`, links it, runs `nginx -t` and reloads (needs the same passwordless `sudo` as the backend). Upload limit is 50m; change `client_max_body_size` there if needed.
3. If you rename the subdomain, edit `server_name` in that file and the two URL vars.

### First admin

Run **Deploy CMS Staging** manually with `create_admin` ticked. It calls `strapi admin:create-user` with the two admin secrets only when `/admin/init` reports no admin (safe to re-run). The password must satisfy Strapi's rules (8+ chars, upper, lower, digit).

### Run the migration

Actions -> **Migrate Legacy Content to CMS Staging** -> Run workflow. Inputs: `sites` (`both`, `motmaina`, `dr_tariq`), `only` (comma list of importer names, empty = all, e.g. `site,blog-category`) and `limit` (empty = full import; `3` = mini migration, see Import runner). It runs `node scripts/import/run.mjs --allow-remote` inside `motmaina-cms-stg` (the importer ships in the image) and prints the per-table report in the job log; re-runs only update. The legacy DBs must be reachable from the staging host. Deploy first so the container runs the latest importer.

## Production deploy

Workflows `prod-deployment.yml` (**Deploy CMS Production**) and `prod-migrate.yml` (**Migrate Legacy Content to CMS Production**), both manual, both on runner `[self-hosted, drtariq-runner-v2]` with GitHub environment `prod` (set required reviewers there: the tag gate stops branch workflows, the reviewers gate stops everything else; check it is active before the first run).

- **Deploy**: choose **Use workflow from -> Tags** (`vX.Y.Z` or `vX.Y.Z-rc.N`, commit must be on master; branches are rejected). It builds `ghcr.io/<owner>/cms-prod:<tag>` (own package, so the staging prune of package `cms` never touches prod images), renders `.env` from `.env.production` (fails closed on missing keys), starts `docker/docker-compose.production.yml` (container `motmaina-cms-prod`, `127.0.0.1:${CMS_HOST_PORT:-1337}`), waits for `/_health` (204, up to ~20 min), deletes `.env`, and adds only the nginx vhost `docker/production/nginx/cms.motmaina.io.conf` (the dr_tariq site config on that host is untouched; the host port must be free, set var `CMS_HOST_PORT` otherwise). Tick `create_admin` on the first run.
- **Rollback**: run **Deploy CMS Production** again from an older tag. Schema changes are forward-only, so for data problems restore the DB snapshot instead.
- **Migrate**: same tag-on-master gate as deploy; type `production` in `confirm`; the rest is the same as staging (`sites`, `only`, `limit`; start with `limit=3`). Deploy first. Re-runs only update.
- **Secrets** (environment `prod`, new values, never reuse staging): the same keys as staging, plus `SENTRY_DSN`. **Vars**: the same as staging; also set `PRODUCTION_SITE_URL=https://motmaina.com`, `SENTRY_ENVIRONMENT` (default `production`), and optionally `CMS_CPUS` / `CMS_MEM_LIMIT` (default 1 CPU / 1g; raise for a full import). Never change `API_TOKEN_SALT` after go-live.
- **Domain**: prod is `cms.motmaina.com` (`server_name` in the nginx file must match `PUBLIC_URL` / `ADMIN_URL`). If it changes, edit all three. The file name keeps `.io` and is cosmetic.
- **After the first deploy**: create the `backend-read` token (see "Backend API token"), run the migration, then check page codes (`scripts/list-pages-without-code.mjs --allow-remote` must exit 0), take a DB snapshot before the first import.

## Run without Docker (external DB, e.g. TiDB Cloud)

Requires Node 22 (`.nvmrc`; Strapi supports 20-24) and a MySQL-compatible database with a `cms` database (`utf8mb4_unicode_ci`).

```bash
nvm use
cp .env.example .env              # fill secrets + DATABASE_* (DATABASE_SSL=true for TiDB Cloud)
npm install
npm run develop                   # http://localhost:1337/admin (auto-reload, content-type builder enabled)
```

Production build: `npm run build && npm run start`.
Stop the Docker stack first (or change `STRAPI_HOST_PORT`), both use port 1337.

## Env keys

| Key | Purpose |
|---|---|
| `APP_KEYS` | Signs cookies/sessions. 4 comma-separated random values |
| `ADMIN_JWT_SECRET` | Signs admin login tokens |
| `API_TOKEN_SALT` | Hashes API tokens. Changing it invalidates every token |
| `ENCRYPTION_KEY` | Lets admins view API tokens again after creation |
| `TRANSFER_TOKEN_SALT` | Hashes tokens for `strapi transfer` |
| `JWT_SECRET` | Users & Permissions plugin tokens |
| `HOST`, `PORT` | Server bind (`0.0.0.0`, `1337`) |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_SSL` | DB for `npm run develop` / deployed envs (ignored by compose) |
| `DATABASE_POOL_MIN`, `DATABASE_POOL_MAX` | Optional pool size (default 2 / 10) |
| `UPLOAD_S3_BUCKET`, `UPLOAD_S3_ACCESS_KEY_ID`, `UPLOAD_S3_SECRET_ACCESS_KEY` | S3-compatible bucket (Alibaba OSS) and its access key. All three set = uploads go to the bucket; any empty = local `public/uploads` |
| `UPLOAD_S3_ENDPOINT`, `UPLOAD_S3_REGION` | OSS endpoint URL (e.g. `https://oss-me-central-1.aliyuncs.com`) and region id (default `us-east-1`) |
| `UPLOAD_CDN_URL` | Public CDN base URL stored in file URLs. Its host is also allowed in the admin CSP `img-src`/`media-src` |
| `UPLOAD_ROOT_PATH` | Key prefix inside the bucket (default `cms`) |
| `UPLOAD_S3_FORCE_PATH_STYLE` | `true` for path-style endpoints such as MinIO (default `false`, OSS uses virtual-hosted style) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | SMTP server for admin password-reset and admin invitation mail (cms M2.5; the copyable link in the admin UI stays as fallback). `SMTP_HOST` empty = nothing is sent. Port default 587; `SMTP_SECURE=true` for implicit TLS (port 465) |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | SMTP login (leave both empty for an open relay). New credentials only, never the legacy dr_tariq `SMTP_*` values |
| `SMTP_FROM`, `SMTP_REPLY_TO` | Sender / reply-to address (reply-to defaults to from) |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | Sentry error reporting via `@strapi/plugin-sentry` (server-side only; Authorization/cookie headers and request bodies are stripped). Empty DSN = off. Environment defaults to `NODE_ENV` |
| `PUBLIC_URL` | Public base URL of the CMS (links in emails, e.g. `https://cms.example.com`). Empty = derived from host/port |
| `ADMIN_URL` | Admin panel URL or path (own subdomain, e.g. `https://cms.example.com/admin`). Empty = `/admin`. Also the base of the admin invitation mail link (`/auth/register?registrationToken=...`, cms M2.5); needs an absolute `ADMIN_URL` or `PUBLIC_URL`; if neither is set no invitation mail is sent (warning in the log, the UI link still works) |
| `PRODUCTION_SITE_URL` | Base URL of the public motmaina site (e.g. `https://motmaina.com`, same name as the marketing app). Fills the empty SEO canonical URL and Open Graph URL of Blog and News on the Motmaina site: `{base}/{locale}/blogs/{slug}` or `/news/{slug}`. Empty = both stay empty. Add it to the GitHub env vars of staging/prod (needs a redeploy) |
| `PRODUCTION_BUSINESS_SITE_URL` | Base URL of the public business site (e.g. `https://business.motmaina.com`). Fills the empty SEO canonical / og:url of News linked to `motmaina_business`: `{base}/{locale}/news/{slug}` (same slug-only shape as motmaina). Defaults to `https://business.motmaina.com` when unset. |
| `SERVER_PROXY` | `true` behind a TLS-terminating proxy (staging/prod): Koa trusts `X-Forwarded-Proto`. Default `false` |
| `STRAPI_HOST_PORT`, `MYSQL_HOST_PORT`, `LOCAL_DB_PASSWORD` | Optional, compose only |

Generate each secret with `openssl rand -base64 16`. Use different values per environment and never change `API_TOKEN_SALT` after go-live.
Never commit `.env`.

## Admin sessions and rate limit

`config/admin.ts` (doc section 06): 30-min access token, 1-h idle timeout, 7-day maximum session. Login and forgot-password use Strapi's built-in rate limit (5 requests per 5 min per email + IP, then HTTP 429). The counter is in memory, so it resets on restart.

## Roles and permissions

Admin role permissions and the Users & Permissions roles live in the DB, so `src/utils/roles.ts` reconciles them on **every boot** (called from `bootstrap` in `src/index.ts`). It covers every `api::*` content type that exists at boot, including new ones and new fields (Strapi seeds Editor/Author only once, on the very first boot).

| Role | Can | Cannot |
|---|---|---|
| Super Admin | Everything (Strapi built-in) | - |
| Editor | Create, edit, delete, publish/unpublish all content in all locales, including Site, About and UI string; media upload (sees all assets, edits only own) | API tokens, Content-Type Builder, users, roles |
| Author | Create and edit **own** entries (`Is creator` condition) of all content types; read all entries (needed for relation pickers); media upload (sees all assets, edits only own) | Publish/unpublish, delete, writing Site / About / UI string (read only), API tokens, Content-Type Builder, users, roles |
| Public (Users & Permissions) | Nothing: no permission rows, REST returns 401 | - |

The Publish button is shown greyed out for an Author on an existing entry (Strapi behaviour); the API answers 403.

How the reconcile treats hand-made changes (the design):
- Every (action, content type) pair of the baseline is **reset to the baseline** on boot: a permission an admin removed from Editor comes back, a publish/delete/config write added to Author is removed, field lists and locale lists are refreshed. Change the baseline in `src/utils/roles.ts`, not in the admin.
- Permissions outside the baseline (e.g. `admin::webhooks.read` added to a role) are **kept**, except API tokens, users, roles and Content-Type Builder, which Editor and Author never keep.
- The Public role loses every permission on boot. Never grant it anything: the backend uses the API token.
- Locales are written as the list of locales at boot; after adding a locale in Settings, restart the CMS.
- Strapi creates a "Read Only" and a "Full Access" API token on the very first boot of an empty DB; bootstrap revokes those two while still untouched (name + default description), so no full-access token exists by default.
- The Authenticated role (end users) is not touched; nobody can register through the API while Public has no permissions.

## Audit logs (cms M2.7)

Strapi CE has no audit log, so the CMS uses the community plugin [`strapi-plugin-audit-logs`](https://github.com/dimitrisganotis/strapi-plugin-audit-logs) 2.1.4 (MIT, Strapi 5 only, MySQL ok, last release 2026-10-27, maintained since 2025, peer `@strapi/strapi ^5`). The only other Strapi 5 candidates on npm were `@devxcommerce/strapi-plugin-audit-log` (1.3.0, first published 2026-06) and `strapi-audit-log` 0.1.0; the official `@strapi/provider-audit-logs-local` is the Enterprise provider for Strapi 4 and does nothing in CE.

- Logs content create/update/delete/publish/unpublish (`api::*`), media and media folders, Users & Permissions users/roles, admin login (success/failure) and logout, into the `audit_logs` table with user, timestamp, IP, user agent, endpoint and a redacted JSON payload. Admin user invites/edits are logged too; failed logins show user `System` (the attempted email is in the payload, never the password).
- **Who sees it:** Super Admin only. The plugin registers "View Audit Logs" / "Access Audit Log Details"; `src/utils/roles.ts` strips `plugin::audit-logs.*` from Editor and Author on every boot (it is in `FORBIDDEN`). Manual cleanup is Super Admin only (plugin built-in). Screen: admin menu "Audit Logs" (`/admin/plugins/audit-logs`).
- **Redaction:** payload keys containing `password`, `token`, `jwt`, `authorization`, `cookie`, `session`, `secret`, `key`, `private` are stored as `[REDACTED]` (list in `config/plugins.ts`).
- **Retention is off** (`deletion.enabled: false`): logs are kept forever. To switch it on, set in `config/plugins.ts` `deletion: { enabled: true, frequency: 'logAge', options: { value: 365, interval: 'day' } }` (or `frequency: 'logCount'`, `options: { value: 100000 }`) and redeploy; the cleanup job then runs daily at midnight.
- **Import runner:** `scripts/import/run.mjs` sets `AUDIT_LOGS_ENABLED=false` for its own process, so an import writes no rows (otherwise one row with the full document per imported entry). Editing in the admin is always logged. Set `AUDIT_LOGS_ENABLED=false` in the environment to disable the plugin entirely.

## Backend API token

One **read-only** token, created by hand in the admin (nothing is auto-created, so no token value ever touches the repo, `.env` or logs):

1. Log in as Super Admin: Settings -> API Tokens -> Create new API Token.
2. Name `backend-read`, token duration **Unlimited**, token type **Read-only**, Save.
3. Copy the token (shown again later because `ENCRYPTION_KEY` is set) into the backend's secret store / env as the Strapi token. Never commit it.

Read-only = `find` and `findOne` on every content type (and `GET /api/upload/files`); `POST`/`PUT`/`DELETE` return 403. A plain `GET` returns **published** entries only (Strapi default); the token can also read drafts with `?status=draft`, so the backend must not send `status=draft`.

Rotate: open the token in Settings -> API Tokens -> Regenerate, put the new value in the backend's secret store, redeploy the backend. The old value stops working at once. Changing `API_TOKEN_SALT` invalidates every token (never change it after go-live).

Image tag convention (cms M1.3), mirroring backend: `ghcr.io/<owner>/cms:<env>-<sha>` and `:<env>-latest`, linux/amd64.

## Rich text (CKEditor 5)

HTML rich text uses the `@_sh/strapi-plugin-ckeditor` custom field (`plugin::ckeditor5.CKEditor`). Use preset `motmaina` (defined in `src/admin/app.tsx`, mirrors the legacy `/acp` toolbar plus horizontal line and Media Library):

```json
"content": {
  "type": "customField",
  "customField": "plugin::ckeditor5.CKEditor",
  "options": { "preset": "motmaina" },
  "pluginOptions": { "i18n": { "localized": true } }
}
```

`pluginOptions.i18n.localized: true` is what makes the editor RTL for `ar` entries (the plugin reads it from the field, also inside components). Legacy HTML round-trips unchanged except the YouTube wrapper `padding-bottom` is normalised to `56.25%`.

## Preview (cms M2.8)

Lightweight preview served by the CMS itself (Strapi 5 Preview, `admin.preview` in `config/admin.ts`). Not the real sites.

- Types with a Preview button: blog, news-item, page (+ sections), consultation-library, video-program (map in `src/utils/preview.ts`). Others (banner, album, achievement, book, categories, tags, video-episode, ...) have no visual page and no button.
- Flow: the admin calls the handler (logged-in session only) -> it returns `/api/preview/<type>/<documentId>?token=...`, a signed URL (HMAC-SHA256 with `ADMIN_JWT_SECRET`, bound to type, document, locale and draft/published status, valid 5 minutes) -> `src/api/preview` verifies it and renders the draft. No token, a forged/expired token, or a token for another document/type = 401. The URL is not public: Strapi's own auth is off on that route and the token is the only credential. Reload the Preview panel to get a fresh link after 5 minutes.
- Page: title, cover image, author/date, brief, HTML body (page: sections; blog/news: FAQ), system font, `dir="rtl"` for `ar`. The HTML goes through an allow-list sanitizer (htmlparser2): no `script`/`style`/`svg`/`object`, no event handlers, only `http(s)`/`mailto`/`tel`/relative links, images only `http(s)`/relative/`data:image/*`, iframes only YouTube / YouTube-nocookie / Vimeo `/embed/`, inline `style` without `url()`/`expression`/`position:fixed`. The response also carries its own CSP (`default-src 'none'`, no script at all), `no-store`, `noindex`, `Referrer-Policy: strict-origin`.
- Framing: the route is same-origin with the admin when `PUBLIC_URL` is empty (relative URL, nothing to configure). With a separate `PUBLIC_URL` host, its origin is added to the admin `frame-src` (`allowedOrigins`) and to the preview's `frame-ancestors` together with the `ADMIN_URL` origin. nginx (`docker/staging/nginx`) passes everything through; Cloudflare does not touch these headers.
- Limits: Strapi sandboxes the preview iframe without `allow-scripts`, so a YouTube/Vimeo embed shows its thumbnail but may not play inside the panel. Live-as-you-type refresh is not provided (Save, then reload the panel).

## SEO on blog and news (cms F9, LP-47)

Blog and News have a root field `seo` (community plugin `@strapi-community/plugin-seo` 2.1.1, project copies of its components with the limits relaxed, plus Twitter fields). A Document Service middleware (`src/utils/seo-fill.ts`) fills only EMPTY values from title, HTML body and cover on create / update / publish. The plugin hard-codes the component uid `shared.seo`, so Site's old component became `shared.site-seo` (table `components_shared_site_seos`) with the migration `database/migrations/2026.11.13T00.00.00.site-seo-component-rename.js`.

Migration safety (SKILLS section 7 exception): idempotent, no-op on a fresh database, touches only the Site SEO table, its link rows and its content-manager config row, and first copies them into backup tables (created only if missing, never overwritten): `bak_f9_components_shared_seos`, `bak_f9_sites_cmps`, `bak_f9_core_store_settings`. They may be dropped once the release is accepted.

Rollback (stop the CMS, deploy the previous image, then in MySQL):

```sql
DROP TABLE IF EXISTS components_shared_seos_cmps;   -- fresh tables of the NEW shared.seo (only if they exist)
DROP TABLE IF EXISTS components_shared_seos;
RENAME TABLE components_shared_site_seos TO components_shared_seos;
-- if that table is lost: CREATE TABLE components_shared_seos LIKE components_shared_site_seos; INSERT INTO components_shared_seos SELECT * FROM bak_f9_components_shared_seos;
UPDATE sites_cmps SET component_type = 'shared.seo' WHERE id IN (SELECT id FROM bak_f9_sites_cmps);
UPDATE strapi_core_store_settings SET `key` = 'plugin_content_manager_configuration_components::shared.seo'
  WHERE `key` = 'plugin_content_manager_configuration_components::shared.site-seo';   -- or restore the row from bak_f9_core_store_settings
```

### How to run the proofs (throwaway MySQL only)

Both scripts create and drop their own databases (`f9v_*`) and refuse to run unless `ALLOW_THROWAWAY_DB=1` and `F9_DB_HOST` is `127.0.0.1`/`localhost` (default `127.0.0.1`; `F9_DB_PORT` default 3399, `F9_DB_USER` default `root`, `F9_DB_PASSWORD` required). They never read `.env`.

```bash
docker run -d --name f9-mysql -e MYSQL_ROOT_PASSWORD="$PW" -p 127.0.0.1:3399:3306 mysql:8.4 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
export ALLOW_THROWAWAY_DB=1 F9_DB_PASSWORD="$PW"
npm run verify:site-seo-migration   # seeds the OLD Site shape, runs the migration: rows, links, config key, backups, 2nd run, fresh DB
npm run e2e:seo-fill                # boots Strapi on a fresh DB: Site rows survive the migration; blog + news SEO fill cases
docker rm -f f9-mysql
```

Both print PASS/FAIL per case and exit non-zero on any failure.
