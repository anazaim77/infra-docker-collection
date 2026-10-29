import type { Core } from '@strapi/strapi';

// Media Library settings live in the DB (plugin store). The upload plugin seeds responsiveDimensions=true on a fresh DB,
// so we flip it to false once (cms M2.9): one image = one file. A marker in our own store key makes this one-shot:
// an admin who turns it back on in Settings -> Media Library keeps it on across restarts.
// Applies to the importer too: it calls the same upload service, which reads these settings.
export async function ensureUploadDefaults(strapi: Core.Strapi) {
  const marker = strapi.store({ type: 'core', name: 'cms', key: 'upload-defaults-m29' });
  if (await marker.get({})) return;
  const svc = strapi.plugin('upload').service('upload');
  await svc.setSettings({ ...(await svc.getSettings()), responsiveDimensions: false });
  await marker.set({ value: true });
}
