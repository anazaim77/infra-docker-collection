import { useEffect, useState } from 'react';
import { MultiSelect, MultiSelectOption } from '@strapi/design-system';
import { useFetchClient, useQueryParams } from '@strapi/strapi/admin';
import { useParams } from 'react-router-dom';
import { SITE_TYPES } from './site-types';
import { sitesFromQuery, withSites } from './site-filter-query';

// cms F14 follow-up (LP-54): the built-in Filters menu shows the `sites` relation as a free text input. This dropdown (list-view `actions` zone,
// next to Filters) lists every Site by name, fetched at runtime so a new Site needs no code change, and writes the same URL filter the built-in
// "Sites is <name>" emits for one site (`$in` for several, OR), so the filter chip and the dropdown stay in sync. No "All sites" option: none selected = no filter.
// Renders only on the 15 types with `sites` (uid list shared with the server: src/utils/site-types.ts). The CM context hook is not exported by
// @strapi/strapi/admin (only by the content-manager internals), so the model uid comes from the route param `slug`.

const SiteFilter = () => {
  const { slug = '' } = useParams();
  const { get } = useFetchClient();
  const [{ query }, setQuery] = useQueryParams<Record<string, any>>();
  const [names, setNames] = useState<string[]>([]);
  const has = SITE_TYPES.includes(slug);

  useEffect(() => {
    if (!has) return;
    let live = true;
    get('/content-manager/collection-types/api::site.site', { params: { page: 1, pageSize: 100, sort: 'name:ASC' } })
      .then((res: any) => live && setNames([...new Set<string>((res.data?.results ?? []).map((s: any) => s.name).filter(Boolean))]))
      .catch(() => {}); // no read access or offline: only the current selection is shown
    return () => {
      live = false;
    };
  }, [has]);

  if (!has) return null;
  const current = sitesFromQuery(query);
  const options = [...names, ...current.filter((c) => !names.includes(c))]; // a URL filter for a name not (yet) loaded still shows
  return (
    <MultiSelect
      size="S"
      aria-label="Filter by site"
      placeholder="Sites"
      value={current}
      onChange={(v: string[]) => {
        const next = withSites(query, v);
        setQuery({ filters: next.filters, page: next.page });
      }}
    >
      {options.map((n) => (
        <MultiSelectOption key={n} value={n}>
          {n}
        </MultiSelectOption>
      ))}
    </MultiSelect>
  );
};

export default SiteFilter;
