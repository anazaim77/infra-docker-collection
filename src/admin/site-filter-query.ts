// cms F14 follow-up (LP-54): URL query logic of the list-view Sites multi-select (src/admin/site-filter.tsx).
// One site: same shape as the built-in relation filter, filters[$and][n][sites][name][$eq]=<name>.
// Two or more (OR): filters[$and][n][sites][name][$in][0]=<a>&filters[$and][n][sites][name][$in][1]=<b>.
// `useQueryParams` hands over the parsed (decoded) query but writes it with encode:false, so values are encoded here on the way out.
type Query = Record<string, any>;

// qs turns `$in[0]=a` into an array (an object {0:'a'} past 20 items), so accept both.
const namesOf = (f: any): string[] | null => {
  const n = f && typeof f === 'object' && Object.keys(f).length === 1 ? f.sites?.name : undefined;
  if (!n || typeof n !== 'object' || Object.keys(n).length !== 1) return null;
  if (typeof n.$eq === 'string') return [n.$eq];
  const list = n.$in && typeof n.$in === 'object' ? Object.values(n.$in) : null;
  return list && list.every((v) => typeof v === 'string') ? (list as string[]) : null;
};

/** Site names selected by the dropdown's own `sites` entries (`$eq` single, built-in chip, `$in` list); [] = no filter. */
export function sitesFromQuery(query: Query): string[] {
  const and = query.filters?.$and;
  return Array.isArray(and) ? [...new Set(and.flatMap((f) => namesOf(f) ?? []))] : [];
}

/**
 * Query with the own `sites` entries replaced by `names` (none = no filter, one = `$eq`, several = `$in`), page reset to 1; other filters,
 * search and sort untouched. A `sites` filter this component cannot represent (e.g. `$contains`, `code`) is kept (ANDed), not dropped.
 */
export function withSites(query: Query, names: string[]): Query {
  const and: any[] = Array.isArray(query.filters?.$and) ? query.filters.$and.filter((f: any) => namesOf(f) === null) : [];
  const enc = names.map(encodeURIComponent);
  if (enc.length === 1) and.push({ sites: { name: { $eq: enc[0] } } });
  else if (enc.length > 1) and.push({ sites: { name: { $in: enc } } });
  const { $and: _drop, ...rest } = query.filters ?? {};
  const filters = and.length || Object.keys(rest).length ? { ...rest, ...(and.length ? { $and: and } : {}) } : undefined;
  return { ...query, filters, page: '1' };
}
