// cms F12 (LP-52): live proof that Page `code` is required + unique, on the DB in the usual DATABASE_* env (local: ~/.herdr/local-stack/cms.env).
// Creates two throwaway pages (code `f12-verify-*`) through strapi.documents() and always deletes them. Run: node scripts/verify-page-code-required.mjs
import { withStrapi } from './backfill-page-codes.mjs';

const uid = 'api::page.page';
const rejects = async (p) => { try { await p; return false; } catch (e) { console.log(`  rejected: ${String(e.message).slice(0, 90)}`); return true; } };

let bad = false;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); bad ||= !ok; };

await withStrapi(async (app) => {
  const docs = app.documents(uid);
  const code = `f12-verify-${Date.now()}`;
  const made = [];
  try {
    // Strapi 5 validates `required` when publishing (drafts may be incomplete), so every check goes through publish()
    const siteId = async (code) => (await app.documents('api::site.site').findFirst({ locale: 'ar', filters: { code } })).documentId;
    const draft = async (data) => { const d = await docs.create({ locale: 'ar', data: { sites: [await siteId('motmaina')], ...data } }); made.push(d.documentId); return d; };
    const nocode = await draft({ title: 'f12 no code' });
    check('publish without code is rejected', await rejects(docs.publish({ documentId: nocode.documentId, locale: 'ar' })));
    const empty = await draft({ title: 'f12 empty code', code: '' });
    check('publish with empty code is rejected', await rejects(docs.publish({ documentId: empty.documentId, locale: 'ar' })));
    const a = await draft({ title: 'f12 a', code });
    await docs.publish({ documentId: a.documentId, locale: 'ar' });
    check('create + publish with code works', (await docs.findOne({ documentId: a.documentId, locale: 'ar', status: 'published' }))?.code === code);
    await docs.update({ documentId: a.documentId, locale: 'ar', data: { title: 'f12 a edited' } });
    await docs.publish({ documentId: a.documentId, locale: 'ar' });
    const u = await docs.findOne({ documentId: a.documentId, locale: 'ar', status: 'published' });
    check('edit + republish of a coded page works, code unchanged', u.title === 'f12 a edited' && u.code === code);
    await docs.update({ documentId: a.documentId, locale: 'ar', data: { code: null } });
    check('publish after clearing the code is rejected', await rejects(docs.publish({ documentId: a.documentId, locale: 'ar' })));
    await docs.update({ documentId: a.documentId, locale: 'ar', data: { code } });
    const dup = await draft({ title: 'f12 dup', sites: [await siteId('dr_tariq')], code }).catch((e) => { console.log(`  rejected: ${String(e.message).slice(0, 90)}`); return null; });
    check('duplicate code is rejected (on create or publish)', dup === null || await rejects(docs.publish({ documentId: dup.documentId, locale: 'ar' })));
  } finally {
    for (const documentId of made) await docs.delete({ documentId });
    const left = await docs.findMany({ filters: { code: { $startsWith: 'f12-verify-' } }, status: 'draft', limit: 5 });
    check('test data removed', left.length === 0);
  }
});
process.exit(bad ? 1 : 0);
