import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, isPublished, makeReport, publicId, richBlank, upsert } from './lib.mjs';

test('richBlank: tags / nbsp / whitespace only is empty, text is not', () => {
  for (const v of [null, undefined, '', '  ', '<p>&nbsp;</p>', '<p> </p>\r\n']) assert.equal(richBlank(v), true, String(v));
  for (const v of ['Soon..', '<p>x</p>', '<img src="a.jpg">x']) assert.equal(richBlank(v), false, v);
});

test('publicId: motmaina = legacy id, dr_tariq = 100000 + legacy id', () => {
  assert.equal(publicId({ site: { code: 'motmaina' } }, 253), 253);
  assert.equal(publicId({ site: { code: 'dr_tariq' } }, 91), 100091);
});

test('dateOf: valid Date only', () => {
  assert.ok(dateOf(new Date('2022-04-13T12:32:33Z')));
  assert.equal(dateOf(null), undefined);
  assert.equal(dateOf(new Date('invalid')), undefined);
});

// upsert against a fake Document Service: rows = [{ documentId, locale, published }]
function fakeStrapi(rows) {
  const calls = [];
  const docs = {
    findFirst: async ({ locale, filters, status }) => rows.find((r) => r.locale === locale && (!filters?.documentId || r.documentId === filters.documentId) && status !== 'published') ?? null,
    update: async (p) => { calls.push(['update', p.locale, p.status]); },
    create: async () => ({ documentId: 'new' }),
    delete: async ({ documentId, locale }) => { calls.push(['delete', locale]); rows.splice(0, rows.length, ...rows.filter((r) => !(r.documentId === documentId && r.locale === locale))); },
    publish: async ({ locale }) => { calls.push(['publish', locale]); },
    unpublish: async ({ documentId, locale }) => { calls.push(['unpublish', locale]); rows.forEach((r) => { if (r.documentId === documentId) r.published = false; }); },
  };
  return {
    calls,
    strapi: {
      documents: () => docs,
      contentType: () => ({ options: { draftAndPublish: true } }),
      db: { query: () => ({ count: async ({ where }) => rows.filter((r) => r.documentId === where.documentId && r.published).length }) },
    },
  };
}
const ctxOf = (strapi) => ({ strapi, report: makeReport(), site: { code: 'motmaina', legacyField: 'legacy_motmaina_id', documentId: 's1' } });

test('upsert: published document ends up draft-only (all locales), writes are drafts', async () => {
  const rows = [{ documentId: 'd1', locale: 'ar', published: true }, { documentId: 'd1', locale: 'en', published: true }];
  const { strapi, calls } = fakeStrapi(rows);
  const ctx = ctxOf(strapi);
  await upsert(ctx, 't', { uid: 'api::x.x', legacyId: 1, ar: {}, en: {} });
  assert.deepEqual(calls, [['update', 'ar', 'draft'], ['update', 'en', 'draft'], ['unpublish', '*']]);
  assert.equal(rows.some((r) => r.published), false);
  assert.equal(ctx.report.row('motmaina', 't').unpublished, 1);
  calls.length = 0;
  await upsert(ctx, 't', { uid: 'api::x.x', legacyId: 1, ar: {}, en: {} }); // already draft: nothing to unpublish
  assert.equal(calls.some((c) => c[0] === 'unpublish'), false);
});

test('upsert: stale en locale is removed when the source translation became empty', async () => {
  const rows = [{ documentId: 'd1', locale: 'ar' }, { documentId: 'd1', locale: 'en' }];
  const { strapi, calls } = fakeStrapi(rows);
  const ctx = ctxOf(strapi);
  await upsert(ctx, 't', { uid: 'api::x.x', legacyId: 1, ar: {}, en: null });
  assert.deepEqual(calls, [['update', 'ar', 'draft'], ['delete', 'en']]);
  assert.deepEqual(rows.map((r) => r.locale), ['ar']);
  assert.equal(ctx.report.row('motmaina', 't').removed_locales, 1);
});

test('upsert: publish true publishes all locales instead of unpublishing', async () => {
  const rows = [{ documentId: 'd1', locale: 'ar', published: true }];
  const { strapi, calls } = fakeStrapi(rows);
  const ctx = ctxOf(strapi);
  await upsert(ctx, 't', { uid: 'api::x.x', legacyId: 1, ar: {}, publish: true });
  assert.deepEqual(calls, [['update', 'ar', 'draft'], ['publish', '*']]);
  assert.equal(ctx.report.row('motmaina', 't').published, 1);
});

test('isPublished: only Status 1', () => {
  assert.equal(isPublished(1), true);
  for (const v of [0, 2, null, undefined, '']) assert.equal(isPublished(v), false, String(v));
});
