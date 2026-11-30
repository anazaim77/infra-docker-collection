import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';

export const QUESTION_ANSWER_UID = 'api::question-answer.question-answer';

/** Normalize a public path for uniqueness (trim; empty → null). */
export function normalizeQaUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const t = url.trim();
  return t.length ? t : null;
}

/**
 * Pure check: does any existing row share both the same url and at least one site with the candidate?
 * `existing` = other question-answer docs with `{ documentId, url, siteDocumentIds[] }`.
 */
export function findUrlSiteConflict(
  candidate: { documentId?: string | null; url: string; siteIds: string[] },
  existing: { documentId: string; url: string; siteIds: string[] }[],
): { documentId: string; siteId: string } | null {
  const sites = new Set(candidate.siteIds.filter(Boolean));
  if (!sites.size || !candidate.url) return null;
  for (const row of existing) {
    if (candidate.documentId && row.documentId === candidate.documentId) continue;
    if (row.url !== candidate.url) continue;
    for (const s of row.siteIds) {
      if (sites.has(s)) return { documentId: row.documentId, siteId: s };
    }
  }
  return null;
}

export function registerQuestionAnswerUnique(strapi: Core.Strapi, rowsAfter: (existing: any[], value: any) => any[]) {
  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    if (ctx.uid !== QUESTION_ANSWER_UID || (ctx.action !== 'create' && ctx.action !== 'update')) return next();
    const data = ctx.params.data ?? {};
    const docs = strapi.documents(QUESTION_ANSWER_UID as any);

    const cur: any =
      ctx.action === 'update'
        ? ((await docs.findOne({
            documentId: ctx.params.documentId,
            status: 'draft',
            populate: { sites: { fields: ['documentId'] } },
          } as any)) ?? {})
        : {};

    const url = normalizeQaUrl('url' in data ? data.url : cur.url);
    if (!url) {
      if (ctx.action === 'create' || 'url' in data) throw new errors.ValidationError('url is required');
      return next();
    }

    let siteIds: string[];
    if ('sites' in data) {
      siteIds = rowsAfter(cur.sites ?? [], data.sites)
        .map((x: any) => (typeof x === 'object' ? x.documentId ?? x.id : x))
        .map(String);
    } else {
      siteIds = (cur.sites ?? []).map((s: any) => String(s.documentId ?? s.id));
    }
    // Resolve numeric ids / codes if the write used connect with incomplete objects — Document Service usually uses documentId.
    const resolved: string[] = [];
    for (const id of siteIds) {
      if (!id || id === 'undefined') continue;
      resolved.push(id);
    }
    if (!resolved.length) {
      // site-sync middleware will reject empty sites; avoid double error here when sites omitted on create
      return next();
    }

    const others: any[] = await docs.findMany({
      status: 'draft',
      filters: { url: { $eq: url } },
      populate: { sites: { fields: ['documentId'] } },
      limit: 100,
    } as any);

    const conflict = findUrlSiteConflict(
      { documentId: ctx.params.documentId, url, siteIds: resolved },
      others.map((r: any) => ({
        documentId: r.documentId,
        url: normalizeQaUrl(r.url) ?? '',
        siteIds: (r.sites ?? []).map((s: any) => String(s.documentId)),
      })),
    );
    if (conflict) {
      throw new errors.ValidationError(
        `A question-answer already uses url "${url}" on the same site (document ${conflict.documentId}). url must be unique per site.`,
      );
    }
    return next();
  });
}
