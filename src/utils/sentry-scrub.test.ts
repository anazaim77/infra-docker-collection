// Sentry event scrubbing. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrub } from './sentry-scrub.ts';

test('filters auth headers, drops cookies and body, keeps the rest', () => {
  const e = scrub({ request: { headers: { Authorization: 'Bearer x', Cookie: 'a=b', 'x-api-key': 'k', accept: '*/*' }, cookies: { a: 'b' }, data: { password: 'p' } } });
  assert.deepEqual(e.request.headers, { Authorization: '[Filtered]', Cookie: '[Filtered]', 'x-api-key': '[Filtered]', accept: '*/*' });
  assert.equal('cookies' in e.request, false);
  assert.equal('data' in e.request, false);
});

test('events without a request pass through', () => {
  const e = { message: 'boom' };
  assert.equal(scrub(e), e);
});
