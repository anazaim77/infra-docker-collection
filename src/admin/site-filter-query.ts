// cms F14 follow-up (LP-54): URL query logic of the list-view Sites dropdown (src/admin/site-filter.tsx).
// Same shape as the built-in relation filter: filters[$and][n][sites][name][$eq]=<Site name>.
// `useQueryParams` hands over the parsed (decoded) query but writes it with encode:false, so values are encoded here on the way out.
type Query = Record<string, any>;
const isSites = (f: any) => f && typeof f === 'object' && 'sites' in f;

/** Site name of the first `sites` name-equals filter in the query, '' when there is none. */
export function siteFromQuery(query: Query): string {
  const and = query.filters?.$and;
  const hit = Array.isArray(and) ? and.find((f) => typeof f?.sites?.name?.$eq === 'string') : undefined;
  return hit ? hit.sites.name.$eq : '';
}

/** Query with every `sites` filter replaced by `name` ('' = all sites), page reset to 1; other filters, search and sort untouched. */
export function withSite(query: Query, name: string): Query {
  const and: any[] = Array.isArray(query.filters?.$and) ? query.filters.$and.filter((f: any) => !isSites(f)) : [];
  if (name) and.push({ sites: { name: { $eq: encodeURIComponent(name) } } });
  const { $and: _drop, ...rest } = query.filters ?? {};
  const filters = and.length || Object.keys(rest).length ? { ...rest, ...(and.length ? { $and: and } : {}) } : undefined;
  return { ...query, filters, page: '1' };
}
