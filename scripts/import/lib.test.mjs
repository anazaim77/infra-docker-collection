import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOf, ensureTargetLocale, isPublished, limitRows, makeReport, parseLimit, publicId, richBlank, upsert } from './lib.mjs';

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
  Object.defineProperties(calls, { lookups: { value: [] }, written: { value: [] } }); // non-enumerable: deepEqual(calls, ...) ignores them
  const docs = {
    findFirst: async ({ locale, filters, status }) => (calls.lookups.push(filters), rows.find((r) => r.locale === locale && (!filters?.documentId || r.documentId === filters.documentId) && status !== 'published') ?? null),
    update: async (p) => { calls.push(['update', p.locale, p.status]); calls.written.push(p.data); },
    create: async (p) => { calls.written.push(p.data); return { documentId: 'new' }; },
    delete: async ({ documentId, locale }) => { calls.push(['delete', locale]); rows.splice(0, rows.length, ...rows.filter((r) => !(r.documentId === documentId && r.locale === locale))); },
    publish: async ({ locale }) => { calls.push(['publish', locale]); },
    unpublish: async ({ documentId, locale }) => { calls.push(['unpublish', locale]); rows.forEach((r) => { if (r.documentId === documentId) r.published = false; }); },
  };
  return {
    calls,
    strapi: {
      documents: () => docs,
      contentType: () => ({ options: { draftAndPublish: true }, attributes: {} }),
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

test('upsert: lookup and writes carry the site enumeration value (cms M6.2)', async () => {
  const { strapi, calls } = fakeStrapi([{ documentId: 'd1', locale: 'ar' }]);
  await upsert(ctxOf(strapi), 't', { uid: 'api::x.x', legacyId: 7, ar: {} });
  assert.deepEqual(calls.lookups[0], { legacy_motmaina_id: 7, site: { $in: ['motmaina', 'both'] } });
  assert.equal(calls.written[0].site, 'motmaina');
  assert.deepEqual(calls.written[0].sites, { connect: ['s1'] }); // additive: never removes a relation (cms F14, LP-54)
});

test('upsert: a new document is created with both the enumeration and the sites relation (cms F14, LP-54)', async () => {
  const { strapi, calls } = fakeStrapi([]);
  await upsert(ctxOf(strapi), 't', { uid: 'api::x.x', legacyId: 9, ar: {} });
  assert.equal(calls.written[0].site, 'motmaina');
  assert.deepEqual(calls.written[0].sites, ['s1']);
});

test('upsert: an entry an editor set to both is found and keeps both (cms F13, LP-54)', async () => {
  const { strapi, calls } = fakeStrapi([{ documentId: 'd1', locale: 'ar', site: 'both' }]);
  await upsert(ctxOf(strapi), 't', { uid: 'api::x.x', legacyId: 7, ar: {} });
  assert.equal(calls.written[0].site, 'both');
  assert.equal('sites' in calls.written[0], false); // site-sync middleware fills it from `both`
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

test('ensureTargetLocale: copies ar row of a relation target that has no en row, skips non-localized targets', async () => {
  const types = {
    'api::blog.blog': { attributes: { category: { type: 'relation', target: 'api::cat.cat' }, tags: { type: 'relation', target: 'api::tag.tag' }, title: { type: 'string' } } },
    'api::cat.cat': { pluginOptions: { i18n: { localized: true } }, options: { draftAndPublish: true }, attributes: {
      name: { type: 'string' }, slug: { type: 'string' }, sort_order: { type: 'integer', pluginOptions: { i18n: { localized: false } } } } },
    'api::tag.tag': { attributes: {} },
  };
  const rows = [{ documentId: 'c1', locale: 'ar', status: 'draft', name: 'قسم', slug: 'qsm', sort_order: 3 }, { documentId: 'c1', locale: 'ar', status: 'published' }];
  const calls = [];
  const match = (r, { locale, status, filters }) => r.locale === locale && (!status || r.status === status) && r.documentId === filters.documentId;
  const strapi = {
    contentType: (u) => types[u],
    documents: () => ({
      findFirst: async (q) => rows.find((r) => match(r, q)) ?? null,
      update: async (q) => { calls.push(['update', q]); rows.push({ documentId: q.documentId, locale: q.locale, status: 'draft' }); },
      publish: async (q) => calls.push(['publish', q]),
    }),
  };
  assert.equal(await ensureTargetLocale(strapi, 'api::blog.blog', { category: 'c1', tags: ['t1'] }), 1);
  assert.deepEqual(calls[0][1].data, { name: 'قسم' }); // slug regenerated, non-localized and relation fields not copied
  assert.equal(calls[1][0], 'publish');
  assert.equal(await ensureTargetLocale(strapi, 'api::blog.blog', { category: 'c1' }), 0); // re-run: nothing to do
});

test('limitRows: no limit keeps all, limit keeps first N plus looked-up rows in order (cms M4.9)', () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({ id }));
  assert.equal(limitRows({}, rows).length, 6);
  assert.deepEqual(limitRows({ limit: 2 }, rows).map((x) => x.id), [1, 2]);
  assert.deepEqual(limitRows({ limit: 2 }, rows, (x) => x.id === 5 || x.id === 2).map((x) => x.id), [1, 2, 5]);
  assert.equal(limitRows({ limit: 10 }, rows).length, 6);
});

test('parseLimit: default full, valid N, and the flag never silently falls back to a full import', () => {
  assert.equal(parseLimit([], {}), undefined);
  assert.equal(parseLimit([], { LIMIT: '' }), undefined);
  assert.equal(parseLimit([], { LIMIT: '3' }), 3);
  assert.equal(parseLimit(['--limit', '5'], { LIMIT: '3' }), 5);
  for (const argv of [['--limit'], ['--limit', ''], ['--limit', '--site', 'x'], ['--limit', '0'], ['--limit', '-1'], ['--limit', '2.5'], ['--limit', 'abc']]) {
    assert.throws(() => parseLimit(argv, {}), /positive integer/, argv.join(' '));
  }
  assert.throws(() => parseLimit(['--limit'], { LIMIT: '3' }), /positive integer/);
  for (const v of ['0', 'x', '1e2', ' 3']) assert.throws(() => parseLimit([], { LIMIT: v }), /positive integer/, v);
});
