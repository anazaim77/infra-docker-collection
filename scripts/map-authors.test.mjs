import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapType } from './map-authors.mjs';
import { makeAuthorResolver } from './import/authors.mjs';

// in-memory Document Service: draft + published rows per (documentId, locale), update touches the draft, publish copies draft -> published
function fake(rows, authors = []) {
  const t = { 'api::blog.blog': rows, 'api::author.author': authors };
  let clock = 100;
  const api = (uid) => ({
    findMany: async ({ status, start = 0, limit = 100 }) => (uid === 'api::author.author' ? t[uid] : t[uid].filter((r) => r.status === status)).slice(start, start + limit),
    create: async ({ data }) => { const r = { documentId: `a${t[uid].length + 1}`, ...data }; t[uid].push(r); return r; },
    update: async ({ documentId, locale, data }) => { const r = t[uid].find((x) => x.documentId === documentId && x.locale === locale && x.status === 'draft'); Object.assign(r, { author_ref: { documentId: data.author_ref } }, { updatedAt: new Date(++clock).toISOString() }); api.log.push('update'); },
    publish: async ({ documentId, locale }) => { const d = t[uid].find((x) => x.documentId === documentId && x.locale === locale && x.status === 'draft'); const p = t[uid].find((x) => x.documentId === documentId && x.locale === locale && x.status === 'published'); Object.assign(p, { author_ref: d.author_ref, updatedAt: d.updatedAt }); api.log.push('publish'); },
  });
  api.log = [];
  return { documents: api, contentType: () => ({ options: { draftAndPublish: true } }), rows: t };
}
const rel = (id) => (id ? { documentId: id } : null);
const row = (documentId, locale, status, author, updatedAt, ref) => ({ documentId, locale, status, author, updatedAt: new Date(updatedAt).toISOString(), author_ref: rel(ref) });

test('mapType links draft and published, reuses names, skips empty, second run changes nothing, edited drafts are not published', async () => {
  const s = fake([
    row('d1', 'ar', 'draft', ' Dr Tariq ', 10), row('d1', 'ar', 'published', ' Dr Tariq ', 10),
    row('d2', 'ar', 'draft', 'Dr Tariq', 10), // draft only
    row('d3', 'ar', 'draft', '   ', 10), row('d4', 'ar', 'draft', null, 10),
    row('d5', 'ar', 'draft', 'Other', 50), row('d5', 'ar', 'published', 'Other', 10), // pending edits
    row('d1', 'en', 'draft', 'Dr Tariq', 10), row('d1', 'en', 'published', 'Dr Tariq', 10),
  ]);
  const run = async (apply) => mapType(s, 'api::blog.blog', await makeAuthorResolver(s, { dry: !apply }), { apply });
  const dry = await run(false);
  assert.equal(s.documents.log.length, 0);
  assert.equal(s.rows['api::author.author'].length, 0);
  assert.deepEqual([dry.with_author, dry.empty_skipped, dry.draft_to_link, dry.published_to_link, dry.pending_manual.length], [4, 2, 4, 2, 1]);
  const a = await run(true);
  assert.equal(s.rows['api::author.author'].length, 2); // 'Dr Tariq' once, 'Other'
  assert.deepEqual([a.draft_to_link, a.published_to_link, a.failed.length], [4, 2, 0]);
  const linked = s.rows['api::blog.blog'].filter((r) => r.author_ref);
  assert.equal(linked.length, 6); // 4 drafts + 2 published, the pending published row and the empty ones stay
  assert.ok(s.rows['api::blog.blog'].every((r) => r.author === null || typeof r.author === 'string')); // strings untouched
  assert.equal(s.rows['api::blog.blog'].find((r) => r.documentId === 'd1' && r.status === 'published' && r.locale === 'ar').author, ' Dr Tariq ');
  const logBefore = s.documents.log.length;
  const b = await run(true);
  assert.equal(s.documents.log.length, logBefore);
  assert.deepEqual([b.draft_to_link, b.published_to_link, b.already_linked, b.pending_manual.length], [0, 0, 3, 1]);
});
