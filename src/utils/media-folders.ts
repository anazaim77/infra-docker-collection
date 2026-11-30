import type { Core } from '@strapi/strapi';

const FOLDER = 'plugin::upload.folder';

// One top-level Media Library folder per kind of content; its slug becomes the bucket prefix (cms M2.6).
export const FOLDERS = ['books', 'blog', 'news', 'banners', 'albums', 'pages', 'partners', 'publishers', 'achievements', 'library'];

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

// 'https://host/cms/books/x.png' (or path-style '/bucket/cms/books/x.png') -> 'books'; flat or foreign url -> ''.
// ponytail: first '/<root>/' match wins, so a bucket named like the root path breaks path-style urls.
export function prefixFromUrl(url: string | undefined, root: string): string {
  let p: string;
  try { p = new URL(url ?? '').pathname; } catch { return ''; }
  const i = p.indexOf(`/${root}/`);
  if (i < 0) return '';
  const parts = p.slice(i + root.length + 2).split('/');
  return parts.slice(0, -1).join('/');
}

// Idempotent: create the missing top-level folders, leave existing ones (and editor changes) alone.
export async function ensureMediaFolders(strapi: Core.Strapi) {
  const folders = await strapi.db.query(FOLDER).findMany({ select: ['name', 'path'] });
  const top = new Set(folders.filter((f: any) => /^\/\d+$/.test(f.path)).map((f: any) => f.name));
  for (const name of FOLDERS) {
    if (!top.has(name)) await strapi.plugin('upload').service('folder').create({ name });
  }
}

// Top-level folder (by id) -> slug used as key prefix; no folder / unusable name -> '' (flat, as before).
async function folderPrefix(strapi: Core.Strapi, folderId: unknown): Promise<string> {
  if (!folderId) return '';
  const folder = await strapi.db.query(FOLDER).findOne({ where: { id: folderId } });
  const topId = Number(folder?.path?.split('/')[1]);
  if (!topId) return '';
  const top = await strapi.db.query(FOLDER).findOne({ where: { pathId: topId } });
  return slug(top?.name ?? '');
}

// The aws-s3 provider builds the object key from file.path, which is not stored in the DB. So:
// - upload/replace (upload service): set data.path (the provider's own `path` input) from the folder / the old url;
// - delete/replace (provider): rebuild file.path from the stored url, so files in sub-prefixes (and formats) are found.
// Local provider: untouched.
export function registerMediaPrefixes(strapi: Core.Strapi) {
  const cfg: any = strapi.config.get('plugin::upload');
  if (cfg.provider !== 'aws-s3') return;
  const root: string = cfg.providerOptions?.rootPath ?? 'cms';
  const provider: any = strapi.plugin('upload').provider;
  const svc: any = strapi.plugin('upload').service('upload');
  // Always from the stored url: a persisted/incoming file.path is not authoritative.
  const withPath = (f: any) => ({ ...f, path: prefixFromUrl(f?.url, root) });

  // Prefix per file (a batch may mix folders): group files by prefix, one service call per group.
  const upload = svc.upload;
  svc.upload = async (args: any, opts: any) => {
    if (args.data?.path) return upload(args, opts);
    const files: any[] = ([] as any[]).concat(args.files);
    const infos: any[] = ([] as any[]).concat(args.data?.fileInfo ?? []);
    const groups = new Map<string, number[]>();
    for (let i = 0; i < files.length; i++) {
      const prefix = await folderPrefix(strapi, infos[i]?.folder);
      groups.set(prefix, [...(groups.get(prefix) ?? []), i]);
    }
    const out: any[] = [];
    for (const [path, idx] of groups) {
      const data = { ...args.data, path, ...(args.data?.fileInfo ? { fileInfo: idx.map((i) => infos[i] ?? {}) } : {}) };
      const res = await upload({ ...args, data, files: idx.map((i) => files[i]) }, opts);
      idx.forEach((i, k) => (out[i] = res[k]));
    }
    return out;
  };

  // Replace keeps hash + url, so it must keep the old prefix too.
  const replace = svc.replace;
  svc.replace = async (id: any, args: any, opts: any) => {
    const old = await svc.findOne(id);
    return replace(id, { ...args, data: { ...args.data, path: prefixFromUrl(old?.url, root) } }, opts);
  };

  const del = provider.delete;
  provider.delete = (file: any, ...a: any[]) => del(withPath(file), ...a);
  for (const m of ['replace', 'replaceStream']) {
    const fn = provider[m];
    if (fn) provider[m] = (n: any, o: any, ...a: any[]) => fn(n, withPath(o), ...a);
  }
}
