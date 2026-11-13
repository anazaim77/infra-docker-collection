// cms F9 e2e: boots Strapi programmatically against a THROWAWAY MySQL and checks, through the Document Service, the SEO auto-fill on
// blog AND news-item, plus that the Site SEO values survive the component rename migration (old Site shape is rebuilt in the DB before boot).
// Run: ALLOW_THROWAWAY_DB=1 F9_DB_PASSWORD=... [F9_DB_HOST=127.0.0.1 F9_DB_PORT=3399 F9_DB_USER=root] npm run e2e:seo-fill
// Orchestrator: creates its own database `f9v_e2e_*`, runs 2 child processes (phase seed, phase main), drops the database. No .env is read.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { guard, connect, createDb, dropDb, dbName, recorder } from './throwaway-db.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const CONF = 'plugin_content_manager_configuration_components::';
const phase = process.argv.find((a) => a.startsWith('--phase='))?.slice(8);

// ---------------------------------------------------------------- child phases (Strapi booted in-process)
async function boot() {
  process.chdir(ROOT);
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const ctx = await compileStrapi({ appDir: ROOT, ignoreDiagnostics: true });
  return createStrapi(ctx).load();
}

const SITE_SEEDS = [
  { code: 'motmaina', name: 'Motmaina', ar: { meta_title: 'عنوان الموقع', meta_description: 'وصف الموقع الطويل', keywords: 'كلمة، أخرى' }, en: { meta_title: 'Site title', meta_description: 'Site description', keywords: 'one, two' } },
  { code: 'dr_tariq', name: 'Dr Tariq', ar: { meta_title: 'دكتور طارق', meta_description: 'وصف', keywords: null } },
];
const readSites = async (strapi) =>
  (await strapi.documents('api::site.site').findMany({ locale: '*', populate: { seo: true } }))
    .map((s) => [s.code, s.locale, s.seo?.meta_title ?? null, s.seo?.meta_description ?? null, s.seo?.keywords ?? null].join('|'))
    .sort();

async function seedPhase() {
  const strapi = await boot();
  for (const s of SITE_SEEDS) {
    // bootstrap (ensureSites) already created the Site documents: write the SEO values into them (create only if missing)
    const docs = strapi.documents('api::site.site');
    const doc = (await docs.findFirst({ filters: { code: s.code } })) ?? (await docs.create({ locale: 'ar', data: { code: s.code, name: s.name } }));
    await docs.update({ documentId: doc.documentId, locale: 'ar', data: { seo: s.ar } });
    if (s.en) await docs.update({ documentId: doc.documentId, locale: 'en', data: { seo: s.en } });
  }
  writeFileSync(process.env.F9_SNAPSHOT, JSON.stringify(await readSites(strapi)));
  await strapi.destroy();
  process.exit(0);
}

const out = (ok, name, detail = '') => console.log(`@@${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);

async function mainPhase() {
  const strapi = await boot();
  const db = strapi.db.connection;
  const t = { check: (n, ok, d) => out(ok, n, d) };
  try {
    // ---- migration preserved the Site rows, through the Document Service, after the real boot (migration + schema sync)
    const before = JSON.parse(readFileSync(process.env.F9_SNAPSHOT, 'utf8'));
    const after = await readSites(strapi);
    t.check('Site SEO (meta_title, meta_description, keywords, ar + en) readable through the Site Document Service after boot, identical to before', JSON.stringify(before) === JSON.stringify(after), `${after.length} Site rows`);
    t.check('backup tables survived the schema sync', (await Promise.all(['bak_f9_components_shared_seos', 'bak_f9_sites_cmps', 'bak_f9_core_store_settings'].map((b) => db.schema.hasTable(b)))).every(Boolean));
    t.check('new shared.seo table exists (blog/news) and Site SEO lives in components_shared_site_seos', (await db.schema.hasColumn('components_shared_seos', 'meta_robots')) && (await db.schema.hasTable('components_shared_site_seos')));

    // ---- SEO fill
    const file = await strapi.db.query('plugin::upload.file').create({ data: { name: 'cover.jpg', hash: 'cover_f9', ext: '.jpg', mime: 'image/jpeg', size: 1, url: '/uploads/cover_f9.jpg', provider: 'local' } });
    const POP = { seo: { populate: { metaImage: true, twitterImage: true, openGraph: { populate: { ogImage: true } } } } };
    const KIND = { blog: 'api::blog.blog', news: 'api::news-item.news-item' };
    for (const [kind, uid] of Object.entries(KIND)) {
      const docs = strapi.documents(uid);
      const tag = (s) => `[${kind}] ${s}`;
      let n = 0;
      const mk = async (data, locale = 'ar') => docs.create({ locale, data: { site: 'motmaina', slug: `f9-${kind}-${randomBytes(4).toString('hex')}-${n++}`, ...data } });
      const get = async (d, locale = 'ar', status = 'draft') => docs.findOne({ documentId: d.documentId, locale, status, populate: POP });
      const idOf = (m) => (m && typeof m === 'object' ? m.id : m);

      // 1 all fields from title, HTML content and cover
      let d = await mk({ title: 'Hello title', content: '<p>Some <b>body</b>&nbsp;text &amp; more</p>', cover_image: file.id });
      let s = (await get(d)).seo;
      t.check(tag('empty seo filled from title, HTML content and cover'), s?.metaTitle === 'Hello title' && s.metaDescription === 'Some body text & more' && idOf(s.metaImage) === file.id &&
        s.openGraph?.ogTitle === 'Hello title' && s.openGraph?.ogDescription === 'Some body text & more' && idOf(s.openGraph?.ogImage) === file.id &&
        s.twitterTitle === 'Hello title' && s.twitterDescription === 'Some body text & more' && idOf(s.twitterImage) === file.id && s.twitterCard === 'summary_large_image', JSON.stringify({ t: s?.metaTitle, d: s?.metaDescription, card: s?.twitterCard }));

      // 2 editor values preserved; twitter follows OG
      d = await mk({ title: 'Article', content: '<p>Body text</p>', seo: { metaTitle: 'Editor title', openGraph: { ogTitle: 'Editor OG' } } });
      s = (await get(d)).seo;
      t.check(tag('editor values kept (metaTitle, ogTitle); others filled; twitterTitle follows OG'), s.metaTitle === 'Editor title' && s.openGraph.ogTitle === 'Editor OG' && s.twitterTitle === 'Editor OG' && s.metaDescription === 'Body text' && s.openGraph.ogDescription === 'Body text');

      // 3 HTML stripping and entities
      d = await mk({ title: 'Strip', content: '<style>p{color:red}</style><script>alert(1)</script><!-- c --><h2>Head</h2><p>A&nbsp;&amp;&nbsp;B &lt;i&gt; &#65;&#x42; &quot;q&quot;</p><ul><li>one</li><li>two</li></ul>مرحبا<br>بالعالم' });
      s = (await get(d)).seo;
      t.check(tag('HTML stripped, entities decoded, block tags separate words, script/style/comment dropped'), s.metaDescription === 'Head A & B <i> AB "q" one two مرحبا بالعالم', JSON.stringify(s.metaDescription));

      // 3b long body cut at a word boundary within 160 / OG 200
      const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
      d = await mk({ title: 'Long', content: `<p>${words}</p>` });
      s = (await get(d)).seo;
      t.check(tag('long body: description <= 160, cut at a word boundary'), s.metaDescription.length <= 160 && s.metaDescription.length > 120 && words.startsWith(s.metaDescription) && words[s.metaDescription.length] === ' ', `len ${s.metaDescription.length}`);

      // 4 Arabic title 90-112 chars
      const ar = 'مطمئنة تطلق فرع استشارات جديد في المنطقة الشرقية لخدمة جميع المراجعين والمراجعات بأحدث الوسائل العلاجية المتوفرة اليوم';
      const title = ar.slice(0, ar.lastIndexOf(' ', 112));
      d = await mk({ title, content: '<p>نص</p>' });
      s = (await get(d)).seo;
      t.check(tag('Arabic title (90-112 chars) cut at a word boundary within 60 / OG 70'), title.length >= 90 && title.length <= 112 && s.metaTitle.length > 0 && s.metaTitle.length <= 60 &&
        title.startsWith(s.metaTitle) && title[s.metaTitle.length] === ' ' && s.openGraph.ogTitle === s.metaTitle && s.twitterTitle === s.metaTitle, `title ${title.length} -> ${s.metaTitle.length}`);

      // 5 empty content leaves descriptions empty
      for (const content of ['', '<p>&nbsp;</p>', null]) {
        d = await mk({ title: 'Empty body', content });
        s = (await get(d)).seo;
        t.check(tag(`empty content (${JSON.stringify(content)}): descriptions stay empty`), !s.metaDescription && !s.openGraph?.ogDescription && !s.twitterDescription && s.metaTitle === 'Empty body');
      }

      // 6 no cover: card summary, no images
      d = await mk({ title: 'No cover', content: '<p>x</p>' });
      s = (await get(d)).seo;
      t.check(tag('no cover: twitterCard = summary and no images'), s.twitterCard === 'summary' && !s.metaImage && !s.twitterImage && !s.openGraph?.ogImage);

      // 7 write that does not touch seo keeps it; 8 publish keeps values
      d = await mk({ title: 'Keep me', content: '<p>Keep body</p>', cover_image: file.id });
      const draft = (await get(d)).seo;
      await docs.update({ documentId: d.documentId, locale: 'ar', data: { site: 'dr_tariq' } });
      const afterWrite = (await get(d)).seo;
      t.check(tag('write that does not touch seo works and leaves seo unchanged (same component row)'), afterWrite.id === draft.id && afterWrite.metaTitle === 'Keep me' && afterWrite.metaDescription === 'Keep body' && (await get(d)).site === 'dr_tariq');
      await docs.publish({ documentId: d.documentId, locale: 'ar' });
      const pub = (await get(d, 'ar', 'published')).seo;
      t.check(tag('publish keeps the values (published copy equals draft)'), pub.metaTitle === 'Keep me' && pub.metaDescription === 'Keep body' && pub.openGraph.ogTitle === 'Keep me' && pub.twitterCard === 'summary_large_image' && idOf(pub.metaImage) === file.id);

      // 7b editing the title later does not overwrite the editor/auto value, a cleared value is refilled
      await docs.update({ documentId: d.documentId, locale: 'ar', data: { title: 'Changed title', seo: { id: draft.id, metaTitle: '' } } });
      s = (await get(d)).seo;
      t.check(tag('a cleared metaTitle is refilled from the new title on save'), s.metaTitle === 'Changed title');

      // 9 new locale
      const e = await mk({ title: 'Arabic title', content: '<p>ar body</p>' });
      await docs.update({ documentId: e.documentId, locale: 'en', data: { title: 'English title', slug: `f9-${kind}-en-${randomBytes(3).toString('hex')}`, content: '<p>en <i>body</i></p>', site: 'motmaina' } });
      const en = (await get(e, 'en')).seo;
      const arS = (await get(e, 'ar')).seo;
      t.check(tag('new locale (en) gets its own seo filled from the en payload; ar untouched'), en?.metaTitle === 'English title' && en.metaDescription === 'en body' && arS.metaTitle === 'Arabic title' && arS.metaDescription === 'ar body');
    }
  } catch (e) {
    out(false, 'e2e ran without an exception', e.stack || e.message);
  }
  await strapi.destroy();
  process.exit(0);
}

if (phase === 'seed') await seedPhase();
if (phase === 'main') await mainPhase();

// ---------------------------------------------------------------- orchestrator
const c = guard();
const t = recorder();
const name = dbName('e2e');
const tmp = mkdtempSync(join(tmpdir(), 'f9e2e-'));
const secret = () => randomBytes(16).toString('hex');
const env = {
  ...process.env,
  NODE_ENV: 'development', HOST: '127.0.0.1', STRAPI_TELEMETRY_DISABLED: 'true', STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
  DATABASE_HOST: c.host, DATABASE_PORT: String(c.port), DATABASE_NAME: name, DATABASE_USERNAME: c.user, DATABASE_PASSWORD: c.password,
  APP_KEYS: [secret(), secret(), secret(), secret()].join(','), API_TOKEN_SALT: secret(), ADMIN_JWT_SECRET: secret(), TRANSFER_TOKEN_SALT: secret(), ENCRYPTION_KEY: secret(), JWT_SECRET: secret(),
  F9_SNAPSHOT: join(tmp, 'sites.json'),
};
delete env.F9_DB_PASSWORD; // the child gets the password only as DATABASE_PASSWORD

const child = (ph) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), `--phase=${ph}`], { cwd: ROOT, env });
    let buf = '';
    const lines = [];
    p.stdout.on('data', (d) => (buf += d));
    p.stderr.on('data', (d) => (buf += d));
    p.on('close', (code) => {
      for (const l of buf.split('\n')) if (l.startsWith('@@')) lines.push(l.slice(2));
      resolve({ code, lines, log: buf.split('\n').filter((l) => !l.startsWith('@@')).join('\n') });
    });
  });

await createDb(c, name);
const k = connect(c, name);
try {
  const seed = await child('seed');
  t.check('phase 1: new code boots on an empty DB and the Site SEO is seeded (3 rows with values: motmaina ar+en, dr_tariq ar)', seed.code === 0 && seed.code === 0 && JSON.parse(readFileSync(env.F9_SNAPSHOT, 'utf8')).filter((r) => r.split('|')[2]).length === 3, seed.code ? seed.log.slice(-600) : readFileSync(env.F9_SNAPSHOT, 'utf8'));
  if (seed.code !== 0) throw new Error('seed failed');

  // rebuild the OLD Site shape: component table `components_shared_seos` (meta_title, meta_description, keywords) linked as `shared.seo`
  const nSite = Number((await k('components_shared_site_seos').count({ c: '*' }))[0].c);
  for (const tb of ['components_shared_seos_cmps', 'components_shared_seos', 'components_shared_open_graphs']) await k.raw('DROP TABLE IF EXISTS ??', [tb]);
  await k.raw('RENAME TABLE components_shared_site_seos TO components_shared_seos');
  await k('sites_cmps').where({ component_type: 'shared.site-seo' }).update({ component_type: 'shared.seo' });
  await k('strapi_core_store_settings').where({ key: CONF + 'shared.site-seo' }).update({ key: CONF + 'shared.seo' });
  // phase 1 already ran (and recorded) the migration as a no-op on the empty DB; a real old database has never run it
  await k('strapi_migrations').where('name', 'like', '%site-seo-component-rename%').delete();
  console.log(`BEFORE migration (old shape rebuilt): components_shared_seos=${nSite} Site SEO rows, links shared.seo=${Number((await k('sites_cmps').where({ component_type: 'shared.seo' }).count({ c: '*' }))[0].c)}`);

  const main = await child('main'); // boot runs the migration, then the schema sync, then the cases
  for (const l of main.lines) t.check(l.replace(/^(PASS|FAIL)\s+/, ''), l.startsWith('PASS'));
  t.check('phase 2: Strapi booted on the old-shape DB and the run finished', main.code === 0 && main.lines.length > 0, main.code ? main.log.slice(-800) : '');
  if (/\b(error|ERROR)\b/.test(main.log.replace(/e2e ran without an exception/g, ''))) {
    console.log('--- boot log contains error lines:\n' + main.log.split('\n').filter((l) => /error/i.test(l)).slice(0, 10).join('\n'));
    t.check('boot log has no error lines', false);
  } else t.check('boot log has no error lines', true);
  console.log(`AFTER migration: bak_f9_* tables=${(await k.raw("SHOW TABLES LIKE 'bak_f9_%'"))[0].length}, components_shared_site_seos=${Number((await k('components_shared_site_seos').count({ c: '*' }))[0].c)} rows`);
} catch (e) {
  t.check('orchestrator ran without an exception', false, e.message);
} finally {
  await k.destroy();
  await dropDb(c, name);
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(t.summary('e2e-seo-fill') ? 1 : 0);
