import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relationRowsAfter } from './single-relation.ts';
import { codesFromSite, registerSiteSync, siteFromCodes } from './site-sync.ts';

test('siteFromCodes / codesFromSite', () => {
  assert.equal(siteFromCodes([]), undefined);
  assert.equal(siteFromCodes(['motmaina']), 'motmaina');
  assert.equal(siteFromCodes(['dr_tariq', 'dr_tariq']), 'dr_tariq');
  assert.equal(siteFromCodes(['motmaina', 'dr_tariq']), 'both');
  assert.deepEqual(codesFromSite('both', ['motmaina', 'dr_tariq']), ['motmaina', 'dr_tariq']);
  assert.deepEqual(codesFromSite('dr_tariq', ['motmaina', 'dr_tariq']), ['dr_tariq']);
  assert.deepEqual(codesFromSite(null, ['motmaina']), []);
});

// the middleware against a fake strapi: sites table + one stored document
function run(action: string, data: any, stored: any = {}) {
  let mw: any;
  const sites = [{ id: 1, documentId: 'sM', code: 'motmaina' }, { id: 2, documentId: 'sD', code: 'dr_tariq' }];
  const strapi: any = {
    documents: Object.assign(() => ({ findOne: async () => stored }), { use: (f: any) => (mw = f) }),
    db: { query: () => ({ findMany: async () => sites }) },
  };
  registerSiteSync(strapi, relationRowsAfter);
  const ctx = { uid: 'api::blog.blog', action, params: { documentId: 'd', locale: 'ar', data } };
  return mw(ctx, async () => ctx.params.data).then((d: any) => d, (e: any) => e);
}

test('sites only -> site is filled; two sites -> both', async () => {
  assert.equal((await run('create', { sites: ['sD'] })).site, 'dr_tariq');
  assert.equal((await run('create', { sites: ['sM', 'sD'] })).site, 'both');
  assert.equal((await run('update', { sites: { connect: [{ documentId: 'sD' }] } }, { site: 'motmaina', sites: [{ documentId: 'sM' }] })).site, 'both');
  assert.equal((await run('update', { sites: { disconnect: [{ documentId: 'sD' }] } }, { site: 'both', sites: [{ documentId: 'sM' }, { documentId: 'sD' }] })).site, 'motmaina');
});

test('site only -> sites is filled when empty, else sites wins', async () => {
  assert.deepEqual((await run('create', { site: 'both' })).sites, ['sM', 'sD']);
  assert.deepEqual((await run('create', { site: 'dr_tariq' })).sites, ['sD']);
  assert.deepEqual((await run('update', { site: 'both' }, { sites: [] })).sites, ['sM', 'sD']);
  const kept = await run('update', { site: 'motmaina', title: 't' }, { site: 'both', sites: [{ documentId: 'sM' }, { documentId: 'sD' }] });
  assert.equal('site' in kept, false);
  assert.equal(kept.title, 't');
});

test('a write without any site is rejected on create, allowed on update; clearing the last site is rejected', async () => {
  assert.match((await run('create', { title: 'x' })).message, /at least one site/);
  assert.equal((await run('update', { title: 'x' })).title, 'x');
  assert.match((await run('update', { sites: [] }, { site: 'motmaina', sites: [{ documentId: 'sM' }] })).message, /at least one site/);
});
