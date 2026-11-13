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

export type Row = { name: string; size: number }[];

/** Puts `rows` first in the edit layout; the other fields keep their relative order (a row emptied by the move disappears). */
export function applyLeadingRows(conf: any, rows: Row[]): boolean {
  const moved = new Set(rows.flat().map((f) => f.name));
  const rest = (conf.layouts.edit as Row[]).map((r) => r.filter((f) => !moved.has(f.name))).filter((r) => r.length);
  const next = [...rows, ...rest];
  if (JSON.stringify(next) === JSON.stringify(conf.layouts.edit)) return false;
  conf.layouts.edit = next;
  return true;
}

/** Puts `rows` last in the edit layout; the other fields keep their relative order (a row emptied by the move disappears). */
export function applyTrailingRows(conf: any, rows: Row[]): boolean {
  const moved = new Set(rows.flat().map((f) => f.name));
  const rest = (conf.layouts.edit as Row[]).map((r) => r.filter((f) => !moved.has(f.name))).filter((r) => r.length);
  const next = [...rest, ...rows];
  if (JSON.stringify(next) === JSON.stringify(conf.layouts.edit)) return false;
  conf.layouts.edit = next;
  return true;
}

/**
 * Author picker (cms F10): the relation `author_ref` takes the slot of the hidden string `author` (or keeps its own slot on a re-run);
 * `reviewers` (when asked) gets its own row right after, then `author` parks in a hidden row (hidden fields stay in the layout, like the legacy ids). Idempotent.
 */
export function applyAuthorLayout(conf: any, withReviewers: boolean): boolean {
  const rows = conf.layouts.edit as Row[];
  const names = ['author', 'author_ref', 'reviewers'];
  const extra: Row[] = [...(withReviewers ? [[{ name: 'reviewers', size: 6 }]] : []), [{ name: 'author', size: 6 }]];
  // Strapi appends a new field at the end: the first run takes the slot of `author`; once laid out (author_ref followed by the extra rows) its own slot is kept
  const i = rows.findIndex((r) => r.some((f) => f.name === 'author_ref'));
  const laid = i > -1 && JSON.stringify(rows.slice(i + 1, i + 1 + extra.length)) === JSON.stringify(extra);
  const anchor = laid || !rows.some((r) => r.some((f) => f.name === 'author')) ? 'author_ref' : 'author';
  const out: Row[] = [];
  let placed = false;
  for (const r of rows) {
    const at = r.findIndex((f) => f.name === anchor);
    const kept = r.filter((f) => !names.includes(f.name));
    if (at > -1 && !placed) {
      placed = true;
      const size = r[at].size;
      kept.splice(r.slice(0, at).filter((f) => !names.includes(f.name)).length, 0, { name: 'author_ref', size });
      out.push(kept, ...extra);
    } else if (kept.length) out.push(kept);
  }
  if (!placed) out.push([{ name: 'author_ref', size: 6 }], ...extra);
  if (JSON.stringify(out) === JSON.stringify(rows)) return false;
  conf.layouts.edit = out;
  return true;
}
