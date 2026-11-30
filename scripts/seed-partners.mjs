#!/usr/bin/env node
/**
 * Idempotent partner logo import (TF-1919).
 *
 * Matches by `slug` (= filename without extension). Re-runs update in place and
 * reuse already-uploaded media files with the same name in the partners folder.
 *
 * Env:
 *   STRAPI_URL / CMS_URL          Strapi base (default http://127.0.0.1:1337)
 *   STRAPI_TOKEN / CMS_TOKEN      Full-access or create/update API token (required unless --dry-run)
 *   SEED_PARTNERS_SITE            Site code (default motmaina); override with --site
 *   PARTNERS_LOGO_BASE_URL        Remote logo base (default https://motmaina.com/logos/partners)
 *
 * Flags:
 *   --dry-run                     Plan only; no uploads or writes
 *   --source-dir <path>           Read logos from a local directory instead of downloading
 *   --site <code>                 Assign partners to this site (default motmaina)
 *   --url <strapi>                Override STRAPI_URL
 *   --token <token>               Override STRAPI_TOKEN
 *
 * Example (local, twice for idempotency):
 *   STRAPI_TOKEN=... npm run seed:partners -- --dry-run
 *   STRAPI_TOKEN=... npm run seed:partners
 *   STRAPI_TOKEN=... npm run seed:partners
 */
import { readFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MEDIA_FOLDER,
  mimeFromFile,
  parseArgs,
  resolveNames,
  slugFromFile,
} from './seed-partners-lib.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(readFileSync(path.join(__dirname, 'partners-manifest.json'), 'utf8'));

async function api(cfg, method, urlPath, { body, formData, query } = {}) {
  const u = new URL(cfg.baseUrl + urlPath);
  if (query) for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const headers = {};
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  let payload;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(u, { method, headers, body: payload });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${urlPath} -> ${res.status}: ${text.slice(0, 500)}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

async function findSite(cfg, code) {
  const json = await api(cfg, 'GET', '/api/sites', {
    query: { 'filters[code][$eq]': code, 'pagination[pageSize]': '1', locale: 'ar' },
  });
  const row = json?.data?.[0];
  if (!row) throw new Error(`Site not found: ${code}`);
  return row.documentId;
}

async function findPartnerBySlug(cfg, slug) {
  const json = await api(cfg, 'GET', '/api/partners', {
    query: {
      'filters[slug][$eq]': slug,
      'pagination[pageSize]': '1',
      locale: 'ar',
      status: 'draft',
      'populate[logo]': 'true',
      'populate[sites][fields][0]': 'code',
    },
  });
  return json?.data?.[0] ?? null;
}

async function findMediaByName(cfg, filename) {
  const json = await api(cfg, 'GET', '/api/upload/files', {
    query: { 'filters[name][$eq]': filename, 'pagination[pageSize]': '5' },
  });
  const rows = Array.isArray(json) ? json : json?.results ?? json?.data ?? [];
  return rows.find((f) => f.name === filename) ?? rows[0] ?? null;
}

/** Best-effort Media Library folder id. Content-API tokens often cannot list/create folders; upload still works without one. */
async function ensureFolder(cfg, name) {
  if (cfg.dryRun) return null;
  try {
    const list = await api(cfg, 'GET', '/api/upload/folders');
    const folders = list?.data ?? list ?? [];
    const found = (Array.isArray(folders) ? folders : []).find((f) => f.name === name || f?.attributes?.name === name);
    if (found) return found.id ?? found.documentId;
    const created = await api(cfg, 'POST', '/api/upload/folders', { body: { name, parent: null } });
    return created?.data?.id ?? created?.id ?? null;
  } catch (e) {
    console.warn(`folder '${name}' skipped (${e.message.slice(0, 120)}); uploading without folder`);
    return null;
  }
}

async function loadLogoBuffer(cfg, file) {
  if (cfg.sourceDir) {
    const p = path.join(cfg.sourceDir, file);
    if (!existsSync(p)) throw new Error(`Local logo missing: ${p}`);
    return readFile(p);
  }
  const url = `${cfg.logoBase}/${encodeURIComponent(file)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${res.status}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadLogo(cfg, file, folderId) {
  // Repo upload config denies image/svg+xml; look for a PNG sibling when seeding an SVG.
  let uploadName = file;
  let sourceFile = file;
  if (/\.svg$/i.test(file)) {
    const png = file.replace(/\.svg$/i, '.png');
    const existingPng = await findMediaByName(cfg, png);
    if (existingPng) return existingPng.id;
    if (cfg.sourceDir) {
      const { existsSync } = await import('node:fs');
      const p = path.join(cfg.sourceDir, png);
      if (existsSync(p)) {
        uploadName = png;
        sourceFile = png;
      } else {
        throw new Error(`SVG not allowed by upload config; provide ${png} next to the SVG (or convert before seeding)`);
      }
    } else {
      throw new Error(`SVG not allowed by upload config; convert ${file} to PNG and re-seed with --source-dir`);
    }
  }
  const existing = await findMediaByName(cfg, uploadName);
  if (existing) return existing.id;
  if (cfg.dryRun) return null;
  const buf = cfg.sourceDir && sourceFile !== file
    ? await readFile(path.join(cfg.sourceDir, sourceFile))
    : await loadLogoBuffer(cfg, sourceFile === file ? file : sourceFile);
  const form = new FormData();
  form.append('files', new Blob([buf], { type: mimeFromFile(uploadName) }), uploadName);
  if (folderId) {
    form.append('fileInfo', JSON.stringify({ name: uploadName, folder: folderId }));
  }
  const uploaded = await api(cfg, 'POST', '/api/upload', { formData: form });
  const row = Array.isArray(uploaded) ? uploaded[0] : uploaded?.[0] ?? uploaded;
  if (!row?.id) throw new Error(`Upload returned no id for ${uploadName}`);
  return row.id;
}

async function upsertPartner(cfg, { entry, siteId, logoId, names }) {
  const slug = slugFromFile(entry.file);
  if (cfg.dryRun) {
    return { action: 'would-upsert', slug, documentId: null };
  }
  const existing = await findPartnerBySlug(cfg, slug);
  const arData = {
    slug,
    name: names.name_ar,
    alt: names.name_ar,
    url: null,
    sort_order: entry.order,
    logo: logoId,
    sites: { set: [siteId] },
  };
  const enData = {
    name: names.name_en,
    alt: names.name_en,
  };

  let documentId = existing?.documentId;
  // status=published: Content API has no reliable /actions/publish for API tokens (405).
  if (existing) {
    await api(cfg, 'PUT', `/api/partners/${documentId}`, {
      query: { locale: 'ar', status: 'published' },
      body: { data: arData },
    });
  } else {
    const created = await api(cfg, 'POST', '/api/partners', {
      query: { locale: 'ar', status: 'published' },
      body: { data: arData },
    });
    documentId = created?.data?.documentId;
    if (!documentId) throw new Error(`Create failed for ${slug}`);
  }

  // English locale row (update creates the locale if missing)
  await api(cfg, 'PUT', `/api/partners/${documentId}`, {
    query: { locale: 'en', status: 'published' },
    body: { data: { ...enData, sites: { set: [siteId] }, logo: logoId, slug, sort_order: entry.order, url: null } },
  });

  return { action: existing ? 'updated' : 'created', slug, documentId };
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2));
  if (!cfg.dryRun && !cfg.token) {
    console.error('STRAPI_TOKEN (or --token) is required unless --dry-run');
    process.exit(2);
  }
  console.log(
    JSON.stringify({
      mode: cfg.dryRun ? 'dry-run' : 'apply',
      url: cfg.baseUrl,
      site: cfg.site,
      source: cfg.sourceDir || cfg.logoBase,
      count: MANIFEST.length,
    }),
  );

  const needsArabic = [];
  let siteId = `dry:${cfg.site}`;
  let folderId = null;
  if (!cfg.dryRun) {
    siteId = await findSite(cfg, cfg.site);
    folderId = await ensureFolder(cfg, MEDIA_FOLDER);
  }
  const report = { created: 0, updated: 0, wouldUpsert: 0, failed: [] };

  for (const entry of MANIFEST) {
    const slug = slugFromFile(entry.file);
    const names = resolveNames(entry);
    if (names.needsArabic) needsArabic.push({ slug, file: entry.file, name_en: names.name_en });
    try {
      const logoId = cfg.dryRun ? null : await uploadLogo(cfg, entry.file, folderId);
      const r = await upsertPartner(cfg, { entry, siteId, logoId, names });
      if (r.action === 'created') report.created++;
      else if (r.action === 'updated') report.updated++;
      else if (r.action === 'would-upsert') report.wouldUpsert++;
      console.log(`${r.action.padEnd(14)} ${slug}`);
    } catch (e) {
      report.failed.push({ slug, error: e.message });
      console.error(`FAILED         ${slug}: ${e.message}`);
    }
  }

  console.log('\nSUMMARY', JSON.stringify(report));
  if (needsArabic.length) {
    console.log('\nNEED_ARABIC_NAME (derived English used for ar):');
    for (const x of needsArabic) console.log(`  ${x.slug}\t${x.name_en}`);
  }
  if (report.failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
