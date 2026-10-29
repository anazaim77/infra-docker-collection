// Legacy comma separated `Tags` string -> Tag documents (cms M3.13).
const TAG = 'api::tag.tag';
// Dedupe key: case and Arabic diacritics are ignored, like the DB unique index (utf8mb4_unicode_ci).
const keyOf = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** "a, b,,c;" -> { tags: ['a','b','c'], empty: 1 }. Separators: , Arabic comma, ; (one legacy row ends with ';'). Duplicates are dropped (first spelling wins). */
export function splitTags(raw) {
  const seen = new Set(), tags = [];
  let empty = 0;
  const parts = String(raw ?? '').split(/[,،;]/).map((p) => p.trim());
  if (parts.length === 1 && !parts[0]) return { tags, empty };
  for (const p of parts) {
    if (!p) { empty++; continue; }
    if (!seen.has(keyOf(p))) { seen.add(keyOf(p)); tags.push(p); }
  }
  return { tags, empty };
}

/** documentIds of the Tag documents for a legacy string, creating missing ones once (map cached on ctx). Odd values go to `lossy(field, value, reason)`. */
export async function tagIds(ctx, raw, lossy) {
  const { strapi, report, site } = ctx;
  const docs = strapi.documents(TAG);
  ctx.tagMap ??= new Map((await docs.findMany({ fields: ['documentId', 'name'], limit: 100000 })).map((t) => [keyOf(t.name), t.documentId]));
  const { tags, empty } = splitTags(raw);
  if (empty && tags.length) lossy('Tags', String(raw).slice(0, 200), `${empty} empty token(s) ignored`);
  const ids = [];
  for (const name of tags) {
    if (name.length > 255) { lossy('Tags', name.slice(0, 200), 'tag longer than 255 characters, skipped'); continue; }
    let id = ctx.tagMap.get(keyOf(name));
    if (!id) {
      id = (await docs.create({ data: { name } })).documentId;
      ctx.tagMap.set(keyOf(name), id);
      report.row(site.code, 'tags').created++;
    }
    ids.push(id);
  }
  return ids;
}
