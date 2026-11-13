import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relationRowsAfter } from './single-relation.ts';
import { codesFromSite, registerSiteSync, siteFromCodes } from './site-sync.ts';

test('siteFromCodes / codesFromSite', () => {
  assert.equal(siteFromCodes([]), undefined);
  assert.equal(siteFromCodes(['motmaina']), 'motmaina');
  assert.equal(siteFromCodes(['dr_tariq', 'dr_tariq']), 'dr_tariq');
  assert.equal(siteFromCodes(['motmaina', 'dr_tariq']), null);
  assert.equal(siteFromCodes(['motmaina', 'dr_tariq', 'third']), null);
  assert.equal(siteFromCodes(['third']), null);
  assert.deepEqual(codesFromSite('dr_tariq', ['motmaina', 'dr_tariq']), ['dr_tariq']);
  assert.deepEqual(codesFromSite('both', ['motmaina', 'dr_tariq']), []); // no longer a value
  assert.deepEqual(codesFromSite(null, ['motmaina']), []);
});

// the middleware against a fake strapi: sites table + one stored document
function run(action: string, data: any, stored: any = {}) {
  let mw: any;
  const sites = [{ id: 1, documentId: 'sM', code: 'motmaina' }, { id: 2, documentId: 'sD', code: 'dr_tariq' }, { id: 3, documentId: 'sT', code: 'third' }];
  const strapi: any = {
    documents: Object.assign(() => ({ findOne: async () => stored }), { use: (f: any) => (mw = f) }),
    db: { query: () => ({ findMany: async () => sites }) },
  };
  registerSiteSync(strapi, relationRowsAfter);
  const ctx = { uid: 'api::blog.blog', action, params: { documentId: 'd', locale: 'ar', data } };
  return mw(ctx, async () => ctx.params.data).then((d: any) => d, (e: any) => e);
}

test('1, 2, 3 sites and an unknown code: site is the code only for one known site, else NULL', async () => {
  assert.equal((await run('create', { sites: ['sD'] })).site, 'dr_tariq');
  assert.equal((await run('create', { sites: ['sM', 'sD'] })).site, null);
  assert.equal((await run('create', { sites: ['sM', 'sD', 'sT'] })).site, null);
  const t = await run('create', { sites: ['sT'] }); // unknown code alone: no crash, no rejection
  assert.equal(t.site, null);
  assert.deepEqual(t.sites, ['sT']);
  assert.equal((await run('update', { sites: { connect: [{ documentId: 'sD' }] } }, { site: 'motmaina', sites: [{ documentId: 'sM' }] })).site, null);
  assert.equal((await run('update', { sites: { disconnect: [{ documentId: 'sD' }] } }, { site: null, sites: [{ documentId: 'sM' }, { documentId: 'sD' }] })).site, 'motmaina');
  assert.equal((await run('update', { sites: { disconnect: [{ documentId: 'sM' }] } }, { site: null, sites: [{ documentId: 'sM' }, { documentId: 'sT' }] })).site, null);
});

test('site only -> sites is filled when empty; a bare site write is ignored when sites exist', async () => {
  assert.deepEqual((await run('create', { site: 'dr_tariq' })).sites, ['sD']);
  assert.deepEqual((await run('update', { site: 'motmaina' }, { sites: [] })).sites, ['sM']);
  assert.match((await run('create', { site: 'both' })).message, /at least one site/); // not a value any more
  const kept = await run('update', { site: 'motmaina', title: 't' }, { site: null, sites: [{ documentId: 'sM' }, { documentId: 'sD' }] });
  assert.equal('site' in kept, false);
  assert.equal(kept.title, 't');
});

test('a write without any site is rejected on create, allowed on update; clearing the last site is rejected', async () => {
  assert.match((await run('update', { sites: [] }, { site: null, sites: [{ documentId: 'sT' }] })).message, /at least one site/);
  assert.match((await run('create', { title: 'x' })).message, /at least one site/);
  assert.equal((await run('update', { title: 'x' })).title, 'x');
  assert.match((await run('update', { sites: [] }, { site: 'motmaina', sites: [{ documentId: 'sM' }] })).message, /at least one site/);
});
