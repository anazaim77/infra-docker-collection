// Author matrix derived from Editor. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorFrom, keepDelete } from './roles.ts';

const CM = 'plugin::content-manager.explorer.';
const p = (op: string, subject: string) => ({ action: CM + op, subject, conditions: [] as string[] });

test('authorFrom', () => {
  const editor = ['read', 'create', 'update', 'delete', 'publish'].flatMap((op) => [p(op, 'api::blog.blog'), p(op, 'api::site.site')]);
  const a = authorFrom([...editor, { action: 'plugin::upload.read' }, { action: 'plugin::upload.assets.update' }, { action: 'plugin::upload.assets.create' }]);
  const has = (op: string, s: string) => a.find((x) => x.action === CM + op && x.subject === s);
  assert.equal(has('publish', 'api::blog.blog'), undefined);
  assert.equal(has('delete', 'api::blog.blog'), undefined);
  assert.deepEqual(has('update', 'api::blog.blog')?.conditions, ['admin::is-creator']);
  assert.deepEqual(has('read', 'api::blog.blog')?.conditions, []);
  assert.ok(has('read', 'api::site.site'));
  assert.equal(has('create', 'api::site.site'), undefined);
  assert.equal(has('update', 'api::site.site'), undefined);
  assert.deepEqual(a.find((x) => x.action === 'plugin::upload.read')?.conditions, []);
  assert.deepEqual(a.find((x) => x.action === 'plugin::upload.assets.update')?.conditions, ['admin::is-creator']);
  assert.deepEqual(a.find((x) => x.action === 'plugin::upload.assets.create')?.conditions, []);
});

test('tag: only Super Admin deletes, create/read stay', () => {
  const ops = ['read', 'create', 'update', 'delete'].map((op) => p(op, 'api::tag.tag'));
  assert.deepEqual(ops.filter(keepDelete).map((x) => x.action.slice(CM.length)), ['read', 'create', 'update']);
  assert.ok(keepDelete(p('delete', 'api::blog.blog')));
  for (const t of ['api::focus-keyword.focus-keyword', 'api::search-intent.search-intent', 'api::author.author']) assert.ok(!keepDelete(p('delete', t)) && keepDelete(p('create', t)));
});
