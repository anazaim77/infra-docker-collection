// cms F19 (LP-59) e2e: SEO defaults and derived Twitter fields on blog AND news-item, through the Document Service, plus the hidden Twitter inputs
// in the content-manager layout of shared.seo. Local feedback batch mode (SKILLS.md): boots Strapi in-process against the shared local DB `cms_feedback_1`
// (refuses any other DB name, never `cms`), creates its own test rows (tags, cover file, blogs, news) and deletes them again; before/after counts are printed.
// Run (secrets come from the local-stack state file, never printed; PRODUCTION_SITE_URL defaults to https://motmaina.com here):
//   (set -a; . ~/.herdr/local-stack/cms.env; set +a; npm run e2e:seo-fill)
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const DB = 'cms_feedback_1';
const BASE = 'https://motmaina.com';
if (process.env.DATABASE_NAME !== DB) {
  console.error(`refusing to run: DATABASE_NAME must be ${DB} (source the local-stack env: set -a; . ~/.herdr/local-stack/cms.env; set +a)`);
  process.exit(2);
}
process.env.PRODUCTION_SITE_URL ||= BASE;
process.env.PORT = '0';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  (${detail})` : ''}`);
};
const idOf = (m) => (m && typeof m === 'object' ? m.id : m);
const KIND = { blog: ['api::blog.blog', 'blogs'], news: ['api::news-item.news-item', 'news'] };
const TW = ['twitterCard', 'twitterTitle', 'twitterDescription', 'twitterImage'];

process.chdir(ROOT);
const { compileStrapi, createStrapi } = require('@strapi/strapi');
const strapi = await createStrapi(await compileStrapi({ appDir: ROOT, ignoreDiagnostics: true })).load();
const created = []; // [uid, documentId]
const tagIds = [];
let file = null;
const counts = async () => Object.fromEntries(await Promise.all(Object.entries(KIND).map(async ([k, [uid]]) => [k, await strapi.documents(uid).count({ locale: '*' })])));
let before = {};
try {
  before = await counts();
  console.log('baseline counts', JSON.stringify(before));
  const sitesDoc = strapi.documents('api::site.site');
  const mtm = (await sitesDoc.findFirst({ filters: { code: 'motmaina' }, locale: 'ar' })).documentId;
  const drt = (await sitesDoc.findFirst({ filters: { code: 'dr_tariq' }, locale: 'ar' })).documentId;
  const run = randomBytes(3).toString('hex');
  const tagDocs = strapi.documents('api::tag.tag');
  const tags = [];
  for (const n of ['zz-f19-b', 'zz-f19-a', 'zz-f19-c']) tags.push(await tagDocs.create({ data: { name: `${n}-${run}` } })); // not alphabetical: relation order must win
  file = await strapi.db.query('plugin::upload.file').create({ data: { name: 'cover.jpg', hash: `cover_f19_${run}`, ext: '.jpg', mime: 'image/jpeg', size: 1, url: `/uploads/cover_f19_${run}.jpg`, provider: 'local' } });
  const POP = { seo: { populate: { metaImage: true, twitterImage: true, openGraph: { populate: { ogImage: true } } } }, tags: true };

  // ---- hidden Twitter inputs in the content-manager layout of shared.seo
  const conf = await strapi.plugin('content-manager').service('components').findConfiguration(strapi.components['shared.seo']);
  check('content-manager layout: the four Twitter inputs are hidden, meta/OG/keywords inputs stay visible',
    TW.every((f) => conf.metadatas[f]?.edit?.visible === false) && ['metaTitle', 'metaDescription', 'keywords', 'canonicalURL'].every((f) => conf.metadatas[f]?.edit?.visible !== false),
    JSON.stringify(TW.map((f) => conf.metadatas[f]?.edit?.visible)));
  check('PRODUCTION_SITE_URL is read from server config', strapi.config.get('server.productionSiteUrl') === process.env.PRODUCTION_SITE_URL);
  const base = String(strapi.config.get('server.productionSiteUrl')).replace(/\/+$/, '');

  for (const [kind, [uid, route]] of Object.entries(KIND)) {
    const docs = strapi.documents(uid);
    const tag = (s) => `[${kind}] ${s}`;
    let n = 0;
    const slugOf = (x) => `zz-f19-${kind}-${run}-${x ?? n++}`;
    const mk = async (data, locale = 'ar') => {
      const d = await docs.create({ locale, data: { slug: slugOf(), sites: [mtm], ...data } });
      created.push([uid, d.documentId]);
      return d;
    };
    const get = async (d, locale = 'ar', status = 'draft') => docs.findOne({ documentId: d.documentId, locale, status, populate: POP });
    const twitterOk = (s) => s.twitterCard === 'summary_large_image' && s.twitterTitle === s.metaTitle && s.twitterDescription === s.metaDescription && idOf(s.twitterImage) === idOf(s.metaImage);

    // 1 empty SEO: everything defaulted
    const slug = `zz-f19-${kind}-${run}-مطمئنة تطلق`;
    let d = await mk({ title: 'Hello title', slug, content: '<p>Some <b>body</b>&nbsp;text &amp; more</p>', cover_image: file.id, tags: tags.map((x) => x.documentId) });
    let s = (await get(d)).seo;
    const url = `${base}/ar/${route}/${encodeURIComponent(slug)}`;
    check(tag('empty seo: title, HTML description, cover, ogTitle/ogDescription/ogImage filled'), s?.metaTitle === 'Hello title' && s.metaDescription === 'Some body text & more' && idOf(s.metaImage) === file.id &&
      s.openGraph?.ogTitle === 'Hello title' && s.openGraph?.ogDescription === 'Some body text & more' && idOf(s.openGraph?.ogImage) === file.id, JSON.stringify(s));
    check(tag('keywords = tag names in relation order'), s.keywords === tags.map((x) => x.name).join(', '), s.keywords);
    check(tag('ogType = article'), s.openGraph?.ogType === 'article', s.openGraph?.ogType);
    check(tag(`canonicalURL and ogUrl = ${base}/ar/${route}/{encoded slug} (motmaina entry)`), s.canonicalURL === url && s.openGraph?.ogUrl === url, `${s.canonicalURL} | ${s.openGraph?.ogUrl}`);
    check(tag('twitter: card summary_large_image; title, description, image follow the meta values'), twitterOk(s), JSON.stringify([s.twitterCard, s.twitterTitle, idOf(s.twitterImage)]));

    // 2 later meta edit: Twitter follows (also an image change)
    await docs.update({ documentId: d.documentId, locale: 'ar', data: { seo: { id: s.id, metaTitle: 'Edited meta title', metaDescription: 'Edited meta description' } } });
    s = (await get(d)).seo;
    check(tag('later meta edit: twitterTitle and twitterDescription follow the new values'), s.metaTitle === 'Edited meta title' && twitterOk(s), JSON.stringify([s.metaTitle, s.twitterTitle, s.twitterDescription]));
    d.slug = slug;

    // 3 editor-set values untouched, Twitter still derived, empty ones filled
    d = await mk({ title: 'Article', content: '<p>Body text</p>', tags: [tags[0].documentId], seo: { metaTitle: 'Editor title', keywords: 'my, own', canonicalURL: 'https://example.org/c', openGraph: { ogTitle: 'Editor OG', ogType: 'website' }, twitterTitle: 'Editor twitter' } });
    s = (await get(d)).seo;
    check(tag('editor-set metaTitle, keywords, canonicalURL, ogTitle, ogType untouched; empty ogUrl/description filled'), s.metaTitle === 'Editor title' && s.keywords === 'my, own' && s.canonicalURL === 'https://example.org/c' &&
      s.openGraph.ogTitle === 'Editor OG' && s.openGraph.ogType === 'website' && s.openGraph.ogUrl?.startsWith(`${base}/ar/${route}/`) && s.metaDescription === 'Body text' && s.openGraph.ogDescription === 'Body text', JSON.stringify(s));
    check(tag('twitter values are derived even when an editor typed one (title follows metaTitle, not OG or the typed value); no cover -> still summary_large_image, no image'),
      s.twitterCard === 'summary_large_image' && s.twitterTitle === 'Editor title' && s.twitterDescription === 'Body text' && !s.twitterImage && !s.metaImage);

    // 4 dr_tariq-only entry: no motmaina.com URL
    d = await mk({ title: 'Dr only', content: '<p>x</p>', sites: [drt] });
    s = (await get(d)).seo;
    check(tag('dr_tariq-only entry: canonicalURL and ogUrl stay empty'), !s.canonicalURL && !s.openGraph?.ogUrl && s.openGraph?.ogType === 'article', JSON.stringify([s.canonicalURL, s.openGraph?.ogUrl]));

    // 5 no tags: keywords empty
    d = await mk({ title: 'No tags', content: '<p>x</p>' });
    s = (await get(d)).seo;
    check(tag('no tags: keywords stay empty'), !s.keywords);

    // 6 tag change refills empty keywords; keywords already set are kept
    await docs.update({ documentId: d.documentId, locale: 'ar', data: { tags: [tags[1].documentId, tags[2].documentId] } });
    s = (await get(d)).seo;
    check(tag('adding tags later fills the empty keywords (relation order)'), s.keywords === `${tags[1].name}, ${tags[2].name}`, s.keywords);
    await docs.update({ documentId: d.documentId, locale: 'ar', data: { tags: [tags[0].documentId] } });
    check(tag('keywords already set are not replaced when tags change'), (await get(d)).seo.keywords === `${tags[1].name}, ${tags[2].name}`);

    // 7 locale in the URL
    const e = await mk({ title: 'Arabic title', content: '<p>ar body</p>' });
    const enSlug = slugOf('en');
    await docs.update({ documentId: e.documentId, locale: 'en', data: { title: 'English title', slug: enSlug, content: '<p>en <i>body</i></p>', sites: [mtm] } });
    const en = (await get(e, 'en')).seo;
    check(tag('new locale (en): own seo, URL with /en/'), en?.metaTitle === 'English title' && en.canonicalURL === `${base}/en/${route}/${enSlug}` && en.openGraph?.ogUrl === en.canonicalURL && twitterOk(en), JSON.stringify([en?.canonicalURL]));

    // 8 publish keeps the values
    await docs.publish({ documentId: e.documentId, locale: 'ar' });
    const pub = (await get(e, 'ar', 'published')).seo;
    check(tag('publish keeps the values (published copy has defaults and derived Twitter)'), pub.metaTitle === 'Arabic title' && pub.openGraph.ogType === 'article' && !!pub.canonicalURL && twitterOk(pub));

    // 8b cms F19 follow-up: a long Arabic slug percent-encodes to more than 255 chars (schema limit of canonicalURL/ogUrl): the write must still succeed, URLs stay empty
    d = await mk({ title: 'Long slug', content: '<p>x</p>', slug: `zz-f19-${kind}-${run}-${'م'.repeat(45)}` });
    s = (await get(d)).seo;
    check(tag('long Arabic slug (> 255 chars encoded): write succeeds, canonicalURL and ogUrl stay empty, defaults filled'), s?.metaTitle === 'Long slug' && !s.canonicalURL && !s.openGraph?.ogUrl, JSON.stringify([s?.canonicalURL]));

    // 9 stripping and cutting (unchanged F9 behaviour)
    d = await mk({ title: 'Strip', content: '<style>p{color:red}</style><script>alert(1)</script><!-- c --><h2>Head</h2><p>A&nbsp;&amp;&nbsp;B &lt;i&gt; &#65;&#x42; &quot;q&quot;</p><ul><li>one</li><li>two</li></ul>مرحبا<br>بالعالم' });
    check(tag('HTML stripped, entities decoded'), (await get(d)).seo.metaDescription === 'Head A & B <i> AB "q" one two مرحبا بالعالم');
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    d = await mk({ title: 'Long', content: `<p>${words}</p>` });
    s = (await get(d)).seo;
    check(tag('long body: description <= 160 cut at a word boundary'), s.metaDescription.length <= 160 && s.metaDescription.length > 120 && words.startsWith(s.metaDescription) && words[s.metaDescription.length] === ' ');
    for (const content of ['', '<p>&nbsp;</p>', null]) {
      d = await mk({ title: 'Empty body', content });
      s = (await get(d)).seo;
      check(tag(`empty content (${JSON.stringify(content)}): descriptions stay empty`), !s.metaDescription && !s.openGraph?.ogDescription && !s.twitterDescription && s.metaTitle === 'Empty body');
    }
  }
} catch (e) {
  check('e2e ran without an exception', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  // self-cleaning through the Document Service (test rows only, found by documentId)
  for (const [uid, documentId] of created) await strapi.documents(uid).delete({ documentId, locale: '*' }).catch((e) => console.log('cleanup failed', uid, e.message));
  for (const t of await strapi.db.query('api::tag.tag').findMany({ where: { name: { $startsWith: 'zz-f19-' } } })) await strapi.documents('api::tag.tag').delete({ documentId: t.documentId });
  if (file) await strapi.db.query('plugin::upload.file').delete({ where: { id: file.id } });
  const after = await counts();
  console.log('counts before', JSON.stringify(before), 'after', JSON.stringify(after));
  check('cleanup: blog and news counts equal the baseline', JSON.stringify(before) === JSON.stringify(after));
  await strapi.destroy();
}
const failed = results.filter((r) => !r).length;
console.log(`e2e-seo-fill: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
