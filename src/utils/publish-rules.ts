import type { Core } from '@strapi/strapi';

// Publish rules (cms M3.12): a published record whose `published_date` lies in the future is hidden from the Content API until then.
// `visibility` (scheduled | live) mirrors that for the admin list. Types are detected by having a `published_date` attribute.

export const visibilityOf = (date: unknown, now = new Date()): 'scheduled' | 'live' =>
  date && new Date(date as string) > now ? 'scheduled' : 'live';

// Null date counts as live.
const liveFilter = (now: Date) => ({ $or: [{ published_date: { $null: true } }, { published_date: { $lte: now.toISOString() } }] });

// REST query -> same query restricted to live records. `status=draft` (preview, backend drafts) is left alone.
export function restrictQuery(query: Record<string, any>, now = new Date()): Record<string, any> {
  if (query.status === 'draft') return query;
  const f = query.filters;
  return { ...query, filters: f && Object.keys(f).length ? { $and: [f, liveFilter(now)] } : liveFilter(now) };
}

const scheduledTypes = (strapi: Core.Strapi) =>
  Object.values(strapi.contentTypes).filter((ct: any) => ct.uid.startsWith('api::') && ct.attributes.published_date && ct.options?.draftAndPublish) as any[];

/** Document Service writes (admin or import): keep `visibility` in step with `published_date`. Returns data to merge. */
export function visibilityPatch(attrs: any, action: string, data: any) {
  if (!attrs.visibility || !(action === 'create' || (data && 'published_date' in data))) return {};
  return { visibility: visibilityOf(data?.published_date) };
}

/** Koa middleware (global::scheduled-visibility): GET /api/<plural> filters, GET /api/<plural>/<documentId> 404s for scheduled records. */
export function scheduledVisibility(strapi: Core.Strapi) {
  const prefix = `${strapi.config.get('api.rest.prefix', '/api')}/`;
  const byPlural = new Map(scheduledTypes(strapi).map((ct) => [ct.info.pluralName, ct.uid]));
  return async (ctx: any, next: () => Promise<any>) => {
    if (ctx.method !== 'GET' || !ctx.path.startsWith(prefix)) return next();
    const [plural, id, ...rest] = ctx.path.slice(prefix.length).split('/');
    const uid = byPlural.get(plural);
    if (!uid || rest.length || ctx.query.status === 'draft') return next();
    if (!id) {
      ctx.query = restrictQuery(ctx.query);
      return next();
    }
    // checked in the DB: `fields=` could leave published_date out of the response
    const row = await strapi.db.query(uid as any).findOne({ where: { documentId: id, publishedAt: { $notNull: true } }, select: ['published_date'] });
    if (row && visibilityOf(row.published_date) === 'scheduled') {
      ctx.status = 404;
      ctx.body = { data: null, error: { status: 404, name: 'NotFoundError', message: 'Not Found', details: {} } };
      return;
    }
    return next();
  };
}

/**
 * Cron (hourly) and boot: set `visibility` on draft and published rows to match `published_date` (scheduled -> live once the date passes;
 * also backfills rows that existed before the field).
 * Query Engine on purpose: `visibility` is derived state, and the Document Service cannot write published rows (updating the draft would
 * turn the document "Modified" or force a republish). Content fields are never touched.
 */
export async function syncVisibility(strapi: Core.Strapi, now = new Date()) {
  const iso = now.toISOString();
  const out: Record<string, { live: number; scheduled: number }> = {};
  for (const ct of scheduledTypes(strapi)) {
    const q = strapi.db.query(ct.uid);
    const nullish = (v: string) => ({ $or: [{ visibility: { $null: true } }, { visibility: { $ne: v } }] });
    const live = await q.updateMany({
      where: { $and: [nullish('live'), { $or: [{ published_date: { $null: true } }, { published_date: { $lte: iso } }] }] },
      data: { visibility: 'live' },
    });
    const scheduled = await q.updateMany({ where: { $and: [nullish('scheduled'), { published_date: { $gt: iso } }] }, data: { visibility: 'scheduled' } });
    out[ct.uid] = { live: live.count, scheduled: scheduled.count };
  }
  return out;
}

// Content-manager metadata (DB-held, like hideLegacyFields in index.ts): read-only `visibility`, shown as a list column. Idempotent.
export async function showVisibilityColumn(strapi: Core.Strapi) {
  const svc = strapi.plugin('content-manager').service('content-types');
  for (const ct of scheduledTypes(strapi)) {
    const conf = await svc.findConfiguration(ct);
    const m = conf.metadatas.visibility;
    if (!m || (m.edit.editable === false && m.list.sortable && conf.layouts.list.includes('visibility'))) continue;
    m.edit.editable = false;
    m.edit.description = 'Set automatically from Published date: scheduled = in the future (hidden from the API until then), live = shown';
    m.list.sortable = true;
    const layoutsList = [...conf.layouts.list.filter((f: string) => f !== 'visibility')];
    layoutsList.splice(Math.min(layoutsList.length, 3), 0, 'visibility'); // ponytail: fixed position, editors can re-order in the admin
    const { settings, metadatas, layouts } = conf;
    await svc.updateConfiguration(ct, { settings, metadatas, layouts: { ...layouts, list: layoutsList } });
  }
}
