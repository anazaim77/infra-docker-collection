// HTML transform for every rich-text field (cms M4.3): inline base64 / legacy-host <img> -> Media Library files.
// rewriteHtml(ctx, html, { table, folder, legacyId }) -> new html. Only the `src` value of an <img> changes; the rest of the HTML is byte-identical.
import { createHash } from 'node:crypto';
import { Parser } from 'htmlparser2';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const FILE = 'plugin::upload.file';
const FOLDER = 'plugin::upload.folder';

// CKEditor output + what legacy editors produced. Anything else is counted in the report (unknown_html_tags).
const KNOWN_TAGS = new Set(('p br strong b em i u s strike del ins span div a img figure figcaption table thead tbody tfoot tr td th caption colgroup col ' +
  'ul ol li h1 h2 h3 h4 h5 h6 blockquote hr iframe sub sup pre code small mark center font abbr cite q dl dt dd').split(' '));

const SRC = /(?<![\w:-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const DATA = /^data:(image\/[\w.+-]+);base64,(.*)$/is;
const EXT = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/x-icon': 'ico' };
const extOf = (mime) => EXT[mime] ?? mime.split('/')[1].replace(/\W.*/, '');

/**
 * Default legacy file fetcher. Per site, `LEGACY_MTM_FILES_BASE_URL` / `LEGACY_DRT_FILES_BASE_URL` (e.g. https://motmaina.com/ or a mounted-folder URL).
 * A src is "legacy" when it is relative, or its host is the base URL host / listed in `LEGACY_<MTM|DRT>_FILES_HOSTS` (comma list; mtm defaults to motmaina.com).
 * Returns { buffer, mime } | null (not a legacy src -> `undefined`, nothing to count). Override with ctx.fetchFile(site, src) (M4.5 reuses this).
 */
export async function fetchLegacyFile(site, src) {
  const key = site.code === 'motmaina' ? 'MTM' : 'DRT';
  const base = process.env[`LEGACY_${key}_FILES_BASE_URL`];
  const hosts = new Set([
    ...(process.env[`LEGACY_${key}_FILES_HOSTS`] ?? (key === 'MTM' ? 'motmaina.com' : '')).split(','),
    base ? new URL(base).host : '',
  ].map((h) => h.trim().replace(/^www\./, '')).filter(Boolean));
  let rel;
  if (/^(https?:)?\/\//i.test(src)) {
    const u = new URL(src, 'https://x');
    if (!hosts.has(u.host.replace(/^www\./, ''))) return undefined; // external (googleusercontent, youtube ...): leave alone
    rel = u.pathname + u.search;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('#')) return undefined; // mailto:, blob:, ...
  else rel = src;
  if (!base) return null;
  try {
    return await getWithRetry(new URL(rel.replace(/^\/+/, ''), base.replace(/\/*$/, '/')));
  } catch {
    return null;
  }
}

// Robust GET: at most FETCH_CONCURRENCY in flight, 30 s timeout, FETCH_RETRIES retries on network errors / 5xx / 429 (a 4xx is final).
// A text/* answer (an HTML error page served with 200) is not a file -> null.
const FETCH_CONCURRENCY = 4;
const FETCH_RETRIES = 2;
let inflight = 0;
const waiting = [];
async function slot() {
  if (inflight >= FETCH_CONCURRENCY) await new Promise((resolve) => waiting.push(resolve));
  inflight++;
}
const release = () => { inflight--; waiting.shift()?.(); };

async function getWithRetry(url) {
  await slot();
  try {
    for (let i = 0; i <= FETCH_RETRIES; i++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (res.ok) {
          const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
          if (mime.startsWith('text/')) return null;
          return { buffer: Buffer.from(await res.arrayBuffer()), mime };
        }
        if (res.status < 500 && res.status !== 429) return null;
      } catch { /* timeout / network: retry */ }
      if (i < FETCH_RETRIES) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
    return null;
  } finally {
    release();
  }
}

const topFolders = new WeakMap();
async function folderId(strapi, name) {
  const cache = topFolders.get(strapi) ?? topFolders.set(strapi, {}).get(strapi);
  if (cache[name]) return cache[name];
  const all = await strapi.db.query(FOLDER).findMany({ where: { name }, select: ['id', 'path'] });
  const top = all.find((f) => /^\/\d+$/.test(f.path)) ?? (await strapi.plugin('upload').service('folder').create({ name }));
  return (cache[name] = { id: top.id, path: top.path });
}

const cache = new WeakMap(); // strapi -> Map<folder:sha, {url,id}> : dedupe inside a run without a DB round trip

/**
 * Upload once per (folder, content hash). The hash lives in the file name `<sha256>.<ext>` (hash/caption/alt are editor-facing or
 * overwritten by Strapi), so a re-run finds it with a name lookup and uploads nothing. Returns { url, id, created }.
 */
export async function uploadOnce(ctx, buffer, mime, folder) {
  const { strapi } = ctx;
  const sha = createHash('sha256').update(buffer).digest('hex');
  const memo = cache.get(strapi) ?? cache.set(strapi, new Map()).get(strapi);
  const key = `${folder}:${sha}`;
  if (memo.has(key)) return { ...memo.get(key), created: false };
  const f = await folderId(strapi, folder);
  const found = await strapi.db.query(FILE).findOne({ where: { name: { $startsWith: `${sha}.` }, folderPath: f.path } });
  if (found) {
    memo.set(key, { url: found.url, id: found.id });
    return { url: found.url, id: found.id, created: false };
  }
  const name = `${sha}.${extOf(mime)}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'cms-img-'));
  try {
    const filepath = path.join(dir, name);
    await writeFile(filepath, buffer);
    const [file] = await strapi.plugin('upload').service('upload').upload({
      data: { fileInfo: { name, folder: f.id } },
      files: { filepath, originalFilename: name, mimetype: mime, size: buffer.length },
    });
    memo.set(key, { url: file.url, id: file.id });
    return { url: file.url, id: file.id, created: true };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Unknown-tag scan. Comments, <script>/<style> bodies are skipped. */
function scanTags(html, row, report, site, table) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of clean.matchAll(/<([a-z][a-z0-9:_-]*)/gi)) {
    const tag = m[1].toLowerCase();
    if (KNOWN_TAGS.has(tag)) continue;
    row.unknown_html_tags++;
    const t = ((report.tags ??= {})[`${site}.${table}`] ??= {});
    t[tag] = (t[tag] ?? 0) + 1;
  }
}

/**
 * Rewrite one rich-text value. ctx = importer ctx (+ optional ctx.fetchFile). opts: { table, folder (Media Library folder, e.g. 'blog'), legacyId (for the report) }.
 * Counters on report.row(site, table): rewritten_images (<img> whose src was replaced), uploaded_files (new Media Library files), missing_files, unknown_html_tags.
 */
export async function rewriteHtml(ctx, html, { table, folder, legacyId }) {
  if (!html) return html;
  const { report, site } = ctx;
  const row = report.row(site.code, table);
  const fetchFile = ctx.fetchFile ?? fetchLegacyFile;
  scanTags(html, row, report, site.code, table);
  // Real <img> elements come from a tokenizer (comments, <script> bodies and other tags' attribute text are never tags). Offsets: [start, end] of the tag text.
  // The sentinel closes an unterminated quote/tag at EOF, so a truncated <img> still surfaces, with end >= html.length.
  const imgs = [];
  const parser = new Parser({ onopentag(name) { if (name === 'img') imgs.push([parser.startIndex, parser.endIndex]); } });
  parser.end(html + `"'>`);
  let out = '';
  let last = 0;
  for (const [start, end] of imgs) {
    const tag = html.slice(start, end + 1);
    if (end >= html.length) {
      // Legacy TEXT columns were cut at 64 KB: an <img> whose base64 is truncated has no closing '>' and cannot be recovered. Drop the fragment, count it as missing.
      if (/data:image/i.test(tag)) {
        out += html.slice(last, start);
        last = html.length;
        row.missing_files++;
        (report.missing ??= []).push({ site: site.code, table, legacy_id: legacyId, src: 'data:image (truncated in legacy, dropped)' });
      }
      continue;
    }
    const sm = SRC.exec(tag);
    const src = sm && (sm[1] ?? sm[2] ?? sm[3]);
    if (!src) continue;
    let file; // { buffer, mime }
    const d = DATA.exec(src.trim());
    if (d) file = { buffer: Buffer.from(d[2].replace(/\s+/g, ''), 'base64'), mime: d[1].toLowerCase() };
    else {
      file = await fetchFile(site, src.replace(/&amp;/g, '&').trim());
      if (file === undefined) continue;
      if (file === null || !file.buffer?.length) {
        row.missing_files++;
        (report.missing ??= []).push({ site: site.code, table, legacy_id: legacyId, src: src.slice(0, 200) });
        continue;
      }
      if (!file.mime?.startsWith('image/')) file.mime = 'image/' + (path.extname(src.split(/[?#]/)[0]).slice(1).toLowerCase().replace('jpg', 'jpeg') || 'jpeg');
    }
    if (!file.buffer.length) continue;
    const { url, created } = await uploadOnce(ctx, file.buffer, file.mime, folder);
    if (created) row.uploaded_files++;
    row.rewritten_images++;
    const at = start + sm.index + sm[0].indexOf(src);
    out += html.slice(last, at) + url;
    last = at + src.length;
  }
  out += html.slice(last);
  return out;
}
