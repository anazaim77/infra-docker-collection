import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';

// cms F3 (LP-48): focus_keyword / search_intent are manyToOne but the Document Service also accepts several values in one write
// (the admin "Create a relation" connects a second one next to the first) and then stores several link rows. Reject it server side.
// cms F18 (LP-58): author_ref gets the same guard on blog, news, consultation library and video program (per-type map).
const SEO = { focus_keyword: 'focus keyword', search_intent: 'search intent' };
const AUTHOR = { author_ref: 'author' };
export const ONE_BY_TYPE: Record<string, Record<string, string>> = {
  'api::blog.blog': { ...SEO, ...AUTHOR },
  'api::news-item.news-item': { ...SEO, ...AUTHOR },
  'api::consultation-library.consultation-library': AUTHOR,
  'api::video-program.video-program': AUTHOR,
};

type Ref = { id?: number | string; documentId?: string };
const ref = (x: any): Ref => (x !== null && typeof x === 'object' ? { id: x.id, documentId: x.documentId } : typeof x === 'string' && !/^\d+$/.test(x) ? { documentId: x } : { id: x });
const same = (a: Ref, b: Ref) =>
  (a.documentId != null && a.documentId === b.documentId) || (a.id != null && b.id != null && String(a.id) === String(b.id));
const list = (v: any): any[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

// Number of distinct related values left on a document after a write. `value` is the field of the write payload
// (array / single = replace, { set, connect, disconnect } = patch of `existing`, null = clear). undefined = field untouched.
export function relationRowsAfter(existing: Ref[], value: any): Ref[] {
  if (value === null) return [];
  const patch = typeof value === 'object' && !Array.isArray(value) && ['set', 'connect', 'disconnect'].some((k) => k in value);
  const ops = patch ? value : { set: list(value) };
  let rows: Ref[] = (ops.set !== undefined ? list(ops.set) : existing).map(ref);
  const gone = list(ops.disconnect).map(ref);
  rows = rows.filter((r) => !gone.some((g) => same(r, g)));
  for (const c of list(ops.connect).map(ref)) if (!rows.some((r) => same(r, c))) rows.push(c);
  return rows.filter((r, i) => rows.findIndex((o) => same(o, r)) === i);
}
export const relationCountAfter = (existing: Ref[], value: any): number => relationRowsAfter(existing, value).length;

export function registerSingleRelation(strapi: Core.Strapi) {
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    const one = ONE_BY_TYPE[ctx.uid];
    if (!one || (ctx.action !== 'create' && ctx.action !== 'update')) return next();
    for (const [field, label] of Object.entries(one)) {
      const value = ctx.params.data?.[field];
      if (value === undefined) continue;
      const plain = value === null || Array.isArray(value) || typeof value !== 'object' || !['connect', 'disconnect'].some((k) => k in value);
      // an update that only connects / disconnects needs the current value; every other shape does not
      const existing: Ref[] =
        ctx.action === 'update' && !plain
          ? list(
              (
                await strapi.documents(ctx.uid).findOne({ documentId: ctx.params.documentId, locale: ctx.params.locale, status: 'draft', populate: [field] } as any)
              )?.[field],
            )
          : [];
      if (relationCountAfter(existing, value) > 1) throw new errors.ValidationError(`Only one ${label} is allowed`);
    }
    return next();
  });
}
