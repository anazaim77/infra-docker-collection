import test from 'node:test';
import assert from 'node:assert/strict';
import { findUrlSiteConflict, normalizeQaUrl } from './question-answer-unique.ts';

test('normalizeQaUrl trims and rejects blanks', () => {
  assert.equal(normalizeQaUrl(' / '), '/');
  assert.equal(normalizeQaUrl('  '), null);
  assert.equal(normalizeQaUrl(null), null);
  assert.equal(normalizeQaUrl('/about'), '/about');
});

test('findUrlSiteConflict: same url on overlapping site', () => {
  const existing = [
    { documentId: 'a', url: '/', siteIds: ['site-motmaina'] },
    { documentId: 'b', url: '/help', siteIds: ['site-biz'] },
  ];
  assert.deepEqual(
    findUrlSiteConflict({ url: '/', siteIds: ['site-motmaina'] }, existing),
    { documentId: 'a', siteId: 'site-motmaina' },
  );
  assert.equal(findUrlSiteConflict({ url: '/', siteIds: ['site-biz'] }, existing), null);
  assert.equal(
    findUrlSiteConflict({ documentId: 'a', url: '/', siteIds: ['site-motmaina'] }, existing),
    null,
  );
});

test('findUrlSiteConflict: same url allowed on different sites', () => {
  const existing = [{ documentId: 'a', url: '/', siteIds: ['site-motmaina'] }];
  assert.equal(findUrlSiteConflict({ url: '/', siteIds: ['site-biz'] }, existing), null);
});
