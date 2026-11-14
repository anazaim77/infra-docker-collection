import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relationRowsAfter } from './single-relation.ts';
import { registerSiteSync } from './site-sync.ts';

// the middleware against a fake strapi: one stored document
function run(action: string, data: any, stored: any = {}, uid = 'api::blog.blog', other: any = null) {
  let mw: any;
  const strapi: any = { documents: Object.assign(() => ({ findOne: async () => stored, findMany: async () => (other ? [other] : []) }), { use: (f: any) => (mw = f) }) };
  registerSiteSync(strapi, relationRowsAfter);
  const ctx = { uid, action, params: { documentId: 'd', locale: 'ar', data } };
  return mw(ctx, async () => ctx.params.data).then((d: any) => d, (e: any) => e);
}

test('create needs at least one site', async () => {
  assert.deepEqual((await run('create', { sites: ['sD'] })).sites, ['sD']);
  assert.match((await run('create', { title: 'x' })).message, /Choose at least one site/);
  assert.match((await run('create', { sites: [] })).message, /Choose at least one site/);
});

test('update: untouched sites pass; clearing the last site is rejected; add/remove keeps at least one', async () => {
  const stored = { sites: [{ documentId: 'sM' }, { documentId: 'sD' }] };
  assert.equal((await run('update', { title: 'x' })).title, 'x');
  assert.match((await run('update', { sites: [] }, stored)).message, /Choose at least one site/);
  assert.match((await run('update', { sites: { disconnect: [{ documentId: 'sM' }, { documentId: 'sD' }] } }, stored)).message, /Choose at least one site/);
  assert.ok(!(await run('update', { sites: { disconnect: [{ documentId: 'sM' }] } }, stored)).message);
  assert.ok(!(await run('update', { sites: { connect: [{ documentId: 'sT' }] } }, { sites: [] })).message);
});

test('other types and other actions are not touched', async () => {
  assert.equal((await run('create', { title: 'x' }, {}, 'api::tag.tag')).title, 'x');
  assert.equal((await run('publish', {})).title, undefined);
});

test('update of a NEW locale row without sites copies the sites of the existing row; existing rows are left alone', async () => {
  const other = { sites: [{ documentId: 'sM' }, { documentId: 'sD' }] };
  assert.deepEqual((await run('update', { title: 'en' }, null, 'api::blog.blog', other)).sites, { connect: ['sM', 'sD'] });
  assert.equal((await run('update', { title: 'en' }, null, 'api::blog.blog', null)).sites, undefined);
  assert.equal((await run('update', { title: 'x' }, { sites: [] }, 'api::blog.blog', other)).sites, undefined);
});
