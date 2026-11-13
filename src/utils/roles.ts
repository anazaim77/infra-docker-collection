import type { Core, UID } from '@strapi/strapi';

// Admin roles + Public role + default API tokens, reconciled on every boot (cms M3.7, doc section 06).
// Role permissions live in the DB; Strapi only seeds Editor/Author once (first boot, with whatever fields and
// content types existed then), so new content types/fields would never reach them. See README "Roles and permissions".

export type Perm = { action: string; subject?: string | null; properties?: any; conditions?: string[] };

const CM = 'plugin::content-manager.explorer.';
const CREATOR = 'admin::is-creator';
// Site configuration: Editor edits it, Author may only read it.
export const CONFIG_TYPES = ['api::site.site'];
// Settings areas (and the Audit Logs plugin, Super Admin only, cms M2.7) neither Editor nor Author may hold (removed if someone adds them by hand).
const FORBIDDEN = ['admin::api-tokens', 'admin::users', 'admin::roles', 'plugin::content-type-builder', 'plugin::audit-logs'];
// Everyone sees every asset (imported files have no owner); editing an asset is limited to its uploader, and nobody
// but Super Admin deletes (no assets.delete permission).
const UPLOAD_ANY = ['plugin::upload.read', 'plugin::upload.configure-view', 'plugin::upload.assets.create', 'plugin::upload.assets.download', 'plugin::upload.assets.copy-link'];
const UPLOAD_OWN = ['plugin::upload.assets.update'];
const UPLOAD = [...UPLOAD_ANY, ...UPLOAD_OWN];

// Types only Super Admin may delete (cms M3.13: a deleted tag silently leaves every post that used it).
export const SUPER_DELETE = ['api::tag.tag', 'api::focus-keyword.focus-keyword', 'api::search-intent.search-intent', 'api::author.author']; // same reason for focus keyword / search intent (cms F3) and author (cms F10)
export const keepDelete = (p: Perm) => !(p.action === CM + 'delete' && SUPER_DELETE.includes(p.subject as string));

const key = (p: Perm) => `${p.action}|${p.subject ?? ''}`;

// Author = Editor minus publish/delete, minus writes on site config; writes limited to own entries (Is creator).
// Read is unconditional: Author must see categories for relation pickers; editing stays own-only.
export function authorFrom(editor: Perm[]): Perm[] {
  return editor.flatMap((p): Perm[] => {
    if (!p.action.startsWith(CM)) return [{ ...p, conditions: UPLOAD_OWN.includes(p.action) ? [CREATOR] : [] }];
    const op = p.action.slice(CM.length);
    if (op === 'publish' || op === 'delete') return [];
    if (op === 'read') return [{ ...p, conditions: [] }];
    if (CONFIG_TYPES.includes(p.subject as string)) return [];
    return [{ ...p, conditions: [CREATOR] }];
  });
}

async function editorPermissions(strapi: Core.Strapi): Promise<Perm[]> {
  const perm = strapi.service('admin::permission');
  const actions = perm.actionProvider.values().filter((a: any) => a.section === 'contentTypes');
  const restrictedSubjects = Object.keys(strapi.contentTypes).filter((u) => !u.startsWith('api::'));
  const list: Perm[] = strapi.service('admin::content-type').getPermissionsWithNestedFields(actions, { restrictedSubjects });
  const codes: string[] = (await strapi.plugin('i18n').service('locales').find()).map((l: any) => l.code);
  const out: Perm[] = [];
  for (const p of list.filter(keepDelete)) {
    const props = { ...p.properties };
    if (await perm.actionProvider.appliesToProperty('locales', p.action, p.subject)) props.locales = codes;
    out.push({ action: p.action, subject: p.subject, properties: props, conditions: [] });
  }
  return [...out, ...UPLOAD.map((action) => ({ action, conditions: UPLOAD_OWN.includes(action) ? [CREATOR] : [] }))];
}

// Managed = every (action, subject) of the baseline. Those are reset to the baseline; everything else a role has
// (e.g. an extra permission an admin added by hand on another subject) is kept. FORBIDDEN prefixes are always removed.
async function reconcile(strapi: Core.Strapi, code: string, desired: Perm[], managed: Set<string>) {
  const roles = strapi.service('admin::role');
  const role = await roles.findOne({ code }, ['permissions']);
  if (!role) return strapi.log.warn(`roles: admin role ${code} not found, skipped`);
  const actions = strapi.service('admin::permission').actionProvider;
  // Stale rows (content type deleted/renamed, plugin removed) fail assignPermissions validation: drop them.
  const exists = (p: Perm) => !!actions.get(p.action) && (!p.subject || !!strapi.contentTypes[p.subject as UID.ContentType]);
  const kept: Perm[] = role.permissions
    .filter((p: Perm) => exists(p) && keepDelete(p) && !managed.has(key(p)) && !FORBIDDEN.some((f) => p.action.startsWith(f)))
    .map(({ action, subject, properties, conditions }: Perm) => ({ action, subject, properties, conditions }));
  await roles.assignPermissions(role.id, [...kept, ...desired]);
}

export async function ensureRoles(strapi: Core.Strapi) {
  const editor = await editorPermissions(strapi);
  const managed = new Set(editor.map(key));
  await reconcile(strapi, 'strapi-editor', editor, managed);
  await reconcile(strapi, 'strapi-author', authorFrom(editor), managed);
}

// Public role: no permission at all (REST is closed to anonymous callers). Hand-added grants are removed on boot.
export async function closePublicRole(strapi: Core.Strapi) {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
  if (role) await strapi.db.query('plugin::users-permissions.permission').deleteMany({ where: { role: role.id } });
}

// Strapi creates "Read Only" and "Full Access" tokens on the very first boot (no users, no tokens). The backend
// token is created by hand (README), so revoke those defaults while still untouched (name + default description).
export async function dropDefaultTokens(strapi: Core.Strapi) {
  const defaults = [
    ['Read Only', 'A default API token with read-only permissions, only used for accessing resources'],
    ['Full Access', 'A default API token with full access permissions, used for accessing or modifying resources'],
  ];
  const svc = strapi.service('admin::api-token-content-api');
  for (const [name, description] of defaults) {
    const found = await strapi.db.query('admin::api-token').findMany({ where: { name, description } });
    for (const t of found) await svc.revoke(t.id);
  }
}
