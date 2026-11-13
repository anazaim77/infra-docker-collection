// Author collection helpers (cms F10, LP-49), shared by the importer and scripts/map-authors.mjs.
const AUTHOR = 'api::author.author';
// Dedupe key: case only. The unique index on `name` (utf8mb4_0900_ai_ci) also ignores Latin accents but keeps Arabic hamza forms apart (alef with and
// without hamza are different names there): folding more here would silently merge two authors, folding less fails loudly on the unique index.
export const authorKey = (s) => s.toLowerCase();

/** Trimmed author name, or null when empty / not a string. */
export function authorName(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return s || null;
}

/**
 * Find-or-create resolver: `resolve(raw, lossy?)` -> Author documentId or null (empty value, or a name over 255 characters which goes to `lossy(field, value, reason)`).
 * The same name (ignoring case/diacritics) always returns the same Author. `resolver.created` counts the Authors created by this resolver; `dry` creates nothing.
 */
export async function makeAuthorResolver(strapi, { dry = false } = {}) {
  const docs = strapi.documents(AUTHOR);
  const map = new Map((await docs.findMany({ fields: ['documentId', 'name'], limit: 100000 })).map((a) => [authorKey(a.name), a.documentId]));
  const resolve = async (raw, lossy = () => {}) => {
    const name = authorName(raw);
    if (!name) return null;
    if (name.length > 255) { lossy('Author', name.slice(0, 200), 'author longer than 255 characters, relation left empty'); return null; }
    const k = authorKey(name);
    let id = map.get(k);
    if (!id) {
      id = dry ? `dry:${k}` : (await docs.create({ data: { name } })).documentId;
      map.set(k, id);
      resolve.created++;
    }
    return id;
  };
  resolve.created = 0;
  return resolve;
}
