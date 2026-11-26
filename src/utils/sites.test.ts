// Site rows in both locales (cms M3.15). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureSites } from './sites.ts';

function fake() {
  const rows: { documentId: string; locale: string; code: string }[] = [];
  const docs = {
    findFirst: async ({ locale = 'ar', filters }: any) =>
      rows.find((r) => r.locale === locale && (filters.code ? r.code === filters.code : r.documentId === filters.documentId)) ?? null,
    create: async ({ data, locale }: any) => { const r = { documentId: `d-${data.code}`, locale, code: data.code }; rows.push(r); return r; },
    update: async ({ documentId, locale, data }: any) => { rows.push({ documentId, locale, code: data.code }); },
  };
  return { rows, strapi: { documents: () => docs } as any };
}

test('creates ar and en row per site, re-run adds nothing', async () => {
  const f = fake();
  await ensureSites(f.strapi);
  assert.deepEqual(f.rows.map((r) => `${r.code}:${r.locale}`).sort(), [
    'dr_tariq:ar', 'dr_tariq:en', 'motmaina:ar', 'motmaina:en', 'motmaina_business:ar', 'motmaina_business:en',
  ]);
  await ensureSites(f.strapi);
  assert.equal(f.rows.length, 6);
});

test('existing ar-only site gets its en row', async () => {
  const f = fake();
  f.rows.push({ documentId: 'old', locale: 'ar', code: 'motmaina' });
  await ensureSites(f.strapi);
  assert.ok(f.rows.some((r) => r.documentId === 'old' && r.locale === 'en'));
});
