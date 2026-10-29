// Upload settings default (cms M2.9). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureUploadDefaults } from './upload-settings.ts';

function fake(settings: any) {
  const kv: any = {};
  return {
    settings: () => settings,
    strapi: {
      store: ({ key }: any) => ({ get: async () => kv[key], set: async ({ value }: any) => { kv[key] = value; } }),
      plugin: () => ({ service: () => ({ getSettings: async () => settings, setSettings: async (v: any) => { settings = v; } }) }),
    } as any,
  };
}

test('turns responsive off once, manual ON survives next boot', async () => {
  const f = fake({ sizeOptimization: true, responsiveDimensions: true, autoOrientation: false });
  await ensureUploadDefaults(f.strapi);
  assert.deepEqual(f.settings(), { sizeOptimization: true, responsiveDimensions: false, autoOrientation: false });
  const on = fake({ responsiveDimensions: true });
  on.strapi.store = f.strapi.store; // marker already set
  await ensureUploadDefaults(on.strapi);
  assert.equal(on.settings().responsiveDimensions, true);
});
