import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage, sanitizeHtml, signToken, verifyToken } from './preview.ts';

const claims = { t: 'blog', d: 'abc', l: 'ar', s: 'draft' };

test('token: valid, tampered, expired, wrong secret', () => {
  const t = signToken('s', claims, 1_000_000);
  assert.equal(verifyToken('s', t, 1_000_000)?.d, 'abc');
  assert.equal(verifyToken('x', t, 1_000_000), null);
  assert.equal(verifyToken('s', t + 'A', 1_000_000), null);
  const [b, m] = t.split('.');
  assert.equal(verifyToken('s', Buffer.from(JSON.stringify({ ...claims, e: 9e9 })).toString('base64url') + '.' + m, 1_000_000), null);
  assert.equal(verifyToken('s', t, 1_000_000 + 301_000), null);
  assert.equal(verifyToken('s', undefined), null);
  assert.equal(verifyToken('s', b), null);
});

test('sanitize: drops scripts, handlers, bad urls, foreign iframes', () => {
  const bad = '<p onclick="x()">a<script>alert(1)</script><style>p{}</style></p><a href="javascript:alert(1)">l</a><a href="java&#x73;cript:1">l2</a>' +
    '<img src="x" onerror="alert(1)"><img src="data:text/html;base64,AAAA"><iframe src="https://evil.example/x"></iframe><svg onload="1"><b>s</b></svg><object data="x">o</object>';
  const out = sanitizeHtml(bad);
  assert.doesNotMatch(out, /script|onclick|onerror|javascript|alert|evil|svg|object|<style/i);
  assert.match(out, /<p>a/);
});

test('sanitize: keeps table, image, youtube, inline style (minus url())', () => {
  const ok = '<table><tbody><tr><td colspan="2" style="border:1px solid red;background:url(http://x/y)">c</td></tr></tbody></table>' +
    '<img src="https://cdn.example/a.png" alt="A"><div style="position:relative"><iframe src="https://www.youtube.com/embed/abc" style="width:100%"></iframe></div><a href="https://e.com/?a=1&b=2">x</a>';
  const out = sanitizeHtml(ok);
  assert.match(out, /<td colspan="2" style="border:1px solid red">c<\/td>/);
  assert.match(out, /<img src="https:\/\/cdn.example\/a.png" alt="A">/);
  assert.match(out, /<iframe src="https:\/\/www.youtube.com\/embed\/abc"/);
  assert.match(out, /href="https:\/\/e.com\/\?a=1&amp;b=2"/);
});

test('page: rtl for ar, title escaped', () => {
  const ar = renderPage('blog', { title: '<b>عنوان</b>', content: '<p>نص</p>' }, 'ar', 'draft');
  assert.match(ar, /dir="rtl"/);
  assert.match(ar, /&lt;b&gt;عنوان/);
  assert.match(renderPage('blog', { title: 't' }, 'en', 'draft'), /dir="ltr"/);
});
