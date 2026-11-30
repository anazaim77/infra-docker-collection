// Pure helpers for scripts/seed-partners.mjs (unit-tested without Strapi/HTTP).

export const DEFAULT_BASE_URL = 'https://motmaina.com/logos/partners';
export const MEDIA_FOLDER = 'partners';

/** Filename without extension -> kebab slug (stable seed key). */
export function slugFromFile(file) {
  const base = String(file).replace(/\.[^.]+$/, '');
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'partner';
}

/** Title-case English name derived from filename when name_en is absent. */
export function nameFromFile(file) {
  const base = String(file).replace(/\.[^.]+$/, '');
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function resolveNames(entry) {
  const derived = nameFromFile(entry.file);
  const name_en = entry.name_en?.trim() || derived;
  const name_ar = entry.name_ar?.trim() || name_en;
  const needsArabic = !entry.name_ar?.trim();
  return { name_en, name_ar, needsArabic, derived };
}

export function parseArgs(argv) {
  const out = {
    dryRun: false,
    sourceDir: null,
    site: process.env.SEED_PARTNERS_SITE || 'motmaina',
    baseUrl: (process.env.STRAPI_URL || process.env.CMS_URL || 'http://127.0.0.1:1337').replace(/\/+$/, ''),
    token: process.env.STRAPI_TOKEN || process.env.CMS_TOKEN || '',
    logoBase: (process.env.PARTNERS_LOGO_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--source-dir') out.sourceDir = argv[++i];
    else if (a === '--site') out.site = argv[++i];
    else if (a === '--url') out.baseUrl = String(argv[++i]).replace(/\/+$/, '');
    else if (a === '--token') out.token = argv[++i];
    else if (a === '--logo-base') out.logoBase = String(argv[++i]).replace(/\/+$/, '');
  }
  return out;
}

export function mimeFromFile(file) {
  const ext = String(file).split('.').pop()?.toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'gif') return 'image/gif';
  return 'application/octet-stream';
}
