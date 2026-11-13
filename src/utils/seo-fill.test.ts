import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFor, cutWords, fillSeo, mediaRef, seoForWrite, stripHtml } from './seo-fill.ts';

test('stripHtml: tags, entities, whitespace', () => {
  assert.equal(stripHtml('<p>Hello&nbsp;<strong>wor</strong>ld</p>\n<p>Next &amp; last &lt;b&gt; &#65;&#x42;</p>'), 'Hello world Next & last <b> AB');
  assert.equal(stripHtml('<h2>One</h2><p>Two</p><br>Three'), 'One Two Three');
  assert.equal(stripHtml('<style>p{color:red}</style><script>alert(1)</script><!-- c --><p>x</p>'), 'x');
  assert.equal(stripHtml('<p>&#0; &unknown; ok</p>'), '&unknown; ok');
  assert.equal(stripHtml(''), '');
  assert.equal(stripHtml(null), '');
  assert.equal(stripHtml('<p>مرحبا&nbsp;بالعالم</p>'), 'مرحبا بالعالم');
});

test('cutWords: word boundary, exact fit, long word, Arabic', () => {
  assert.equal(cutWords('short', 60), 'short');
  assert.equal(cutWords('aaa bbb ccc', 7), 'aaa bbb'); // next char is a space: whole words fit
  assert.equal(cutWords('aaa bbb ccc', 9), 'aaa bbb');
  assert.equal(cutWords('abcdefghij', 4), 'abcd'); // no space: hard cut
  assert.equal(cutWords('  a   b  ', 60), 'a b');
  assert.equal(cutWords(undefined, 5), '');
  const ar = 'مطمئنة تطلق فرع استشارات جديد في المنطقة الشرقية لخدمة جميع المراجعين والمراجعات بأحدث الوسائل العلاجية المتوفرة';
  assert.ok(ar.length > 90);
  const cut = cutWords(ar, 60);
  assert.ok(cut.length <= 60 && ar.startsWith(cut) && ar[cut.length] === ' ' && !cut.endsWith(' '));
  assert.equal(cutWords('😀😀😀😀', 3), '😀'); // not in the middle of a surrogate pair
});

test('cardFor', () => {
  assert.equal(cardFor(true), 'summary_large_image');
  assert.equal(cardFor(false), 'summary');
});

test('mediaRef', () => {
  assert.equal(mediaRef(null), null);
  assert.equal(mediaRef(5), 5);
  assert.equal(mediaRef({ id: 7, documentId: 'x' }), 7);
  assert.equal(mediaRef({ documentId: 'x' }), 'x');
  assert.equal(mediaRef([{ id: 3 }]), 3);
  assert.equal(mediaRef([]), null);
});

test('fillSeo: everything empty -> all fields from title, content, cover', () => {
  const s = fillSeo(null, { title: 'My title', content: '<p>Body &amp; text</p>', cover: { id: 9 } });
  assert.deepEqual(s, {
    metaTitle: 'My title',
    metaDescription: 'Body & text',
    metaImage: 9,
    twitterTitle: 'My title',
    twitterDescription: 'Body & text',
    twitterImage: 9,
    twitterCard: 'summary_large_image',
    openGraph: { ogImage: 9, ogTitle: 'My title', ogDescription: 'Body & text' },
  });
});

test('fillSeo: editor values are kept, derived values follow them', () => {
  const s = fillSeo({ metaTitle: 'Mine', openGraph: { ogTitle: 'OG mine' }, twitterCard: 'summary' }, { title: 'T', content: '<p>C</p>', cover: 4 });
  assert.equal(s.metaTitle, 'Mine');
  assert.equal(s.openGraph.ogTitle, 'OG mine');
  assert.equal(s.twitterTitle, 'OG mine');
  assert.equal(s.twitterCard, 'summary'); // not overwritten although an image exists
  assert.equal(s.metaDescription, 'C');
});

test('fillSeo: no content / no cover leave description and images empty, card summary', () => {
  const s = fillSeo({ metaTitle: '  ' }, { title: 'T', content: '', cover: null });
  assert.equal(s.metaTitle, 'T');
  assert.ok(!('metaDescription' in s) && !('metaImage' in s) && !('twitterImage' in s));
  assert.deepEqual(s.openGraph, { ogTitle: 'T' });
  assert.equal(s.twitterCard, 'summary');
});

test('fillSeo: nothing to derive leaves an empty object, input untouched', () => {
  assert.deepEqual(fillSeo(undefined, { title: '', content: null, cover: null }), { twitterCard: 'summary' });
  const input = { metaTitle: 'x', openGraph: {} };
  fillSeo(input, { title: 'T', cover: 1 });
  assert.deepEqual(input, { metaTitle: 'x', openGraph: {} });
});

test('fillSeo: long title cut to 60 / og 70, long body to 160 / 200', () => {
  const title = 'كلمة '.repeat(30).trim();
  const s = fillSeo(null, { title, content: `<p>${'نص '.repeat(100)}</p>` });
  assert.ok(s.metaTitle.length <= 60 && title.startsWith(s.metaTitle));
  assert.ok(s.metaDescription.length <= 160);
  assert.equal(s.openGraph.ogTitle, s.metaTitle);
  assert.equal(s.openGraph.ogDescription, s.metaDescription);
});

test('seoForWrite: media objects become ids, component ids stay', () => {
  assert.equal(seoForWrite(null), null);
  const w = seoForWrite({ id: 1, metaTitle: 'a', metaImage: { id: 5, url: 'x' }, twitterImage: null, openGraph: { id: 2, ogImage: { id: 6 } } });
  assert.deepEqual(w, { id: 1, metaTitle: 'a', metaImage: 5, twitterImage: null, openGraph: { id: 2, ogImage: 6 } });
  assert.deepEqual(seoForWrite({ id: 1, openGraph: null }), { id: 1 });
});
