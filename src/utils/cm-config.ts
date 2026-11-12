import type { Core } from '@strapi/strapi';

// Content-manager configuration (labels, layout) lives in the DB; bootstrap writes it so a fresh database matches.
// Every helper is idempotent: it changes `conf` in place and returns true only when something differed.

/** Admin labels: { field: 'Label' }. */
export function applyLabels(conf: any, labels: Record<string, string>): boolean {
  let changed = false;
  for (const [f, label] of Object.entries(labels)) {
    const edit = conf.metadatas[f]?.edit;
    if (!edit || edit.label === label) continue;
    edit.label = label;
    changed = true;
  }
  return changed;
}

export async function updateConf(strapi: Core.Strapi, uid: string, change: (conf: any) => boolean) {
  const svc = strapi.plugin('content-manager').service('content-types');
  const ct = strapi.contentType(uid as any);
  const conf = await svc.findConfiguration(ct);
  if (!change(conf)) return;
  const { settings, metadatas, layouts } = conf;
  await svc.updateConfiguration(ct, { settings, metadatas, layouts });
}
