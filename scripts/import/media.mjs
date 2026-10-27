// Media columns (cms M4.5): legacy filename -> fetched from the legacy server -> Media Library file id for the record's media field.
import path from 'node:path';
import { fetchLegacyFile, uploadOnce } from './html.mjs';
import { blank } from './lib.mjs';

/**
 * Legacy upload dir per `<site>.<table>.<column>`, relative to LEGACY_<MTM|DRT>_FILES_BASE_URL (the site root, e.g. https://motmaina.com/).
 * Derived from the legacy views/controllers (all Q6): `base_url('content/<dir>/' . $row->Col)` and `$GLOBALS['img_*_dir']`.
 * `null` = no code in the legacy repo builds a URL for this column (reported as missing).
 */
export const LEGACY_DIR = {
  'motmaina.news.Picture': 'content/news/',
  'motmaina.articles.Picture': 'content/articles/',
  'motmaina.library.Picture': 'content/library/',
  'motmaina.website_slider.Slide_Image': 'content/slides/',
  'motmaina.website_slider.Slide_Image_Phone': 'content/slides/',
  'dr_tariq.news.Picture': 'content/news/',
  'dr_tariq.library.Picture': 'content/library/',
  'dr_tariq.clients.Picture': 'content/clients/',
  'dr_tariq.services.Original_Img': 'content/services/',
  'dr_tariq.services.Icon': 'content/services/',
  'dr_tariq.albums.Original_Img': 'content/work/',
  'dr_tariq.albums.Thumbnail': 'content/work/',
  'dr_tariq.counting.Icon': 'content/counting/',
  'dr_tariq.website_slider.Slide_Image': 'content/slides/',
  'dr_tariq.website_slider.Slide_Image_Phone': 'content/slides/',
  'dr_tariq.aboutus.Picture': null,
};

const imageMime = (file, filename) =>
  file.mime?.startsWith('image/') ? file.mime : 'image/' + (path.extname(filename).slice(1).toLowerCase().replace('jpg', 'jpeg') || 'jpeg');

/**
 * Attach the file of one row. `columns` = candidates in order (first one that can be fetched wins, e.g. book cover = Original_Img else Icon).
 * Returns the Media Library file id; `undefined` when the row has no filename or nothing could be fetched (field is then not written, so an
 * already attached file survives a flaky run). A fetch failure counts into missing_files + report.missing, a success into attached_files /
 * uploaded_files (new Media Library file only). ctx.fetchFile(site, src) overrides the HTTP fetcher.
 */
export async function attachMedia(ctx, { table, row, id, columns, folder }) {
  const { site, report } = ctx;
  const r = report.row(site.code, table);
  const names = columns.filter((c) => !blank(row[c]));
  if (!names.length) return undefined;
  const fetchFile = ctx.fetchFile ?? fetchLegacyFile;
  const tried = [];
  const by = (column, k) => { const m = ((report.media ??= {})[`${site.code}.${table}.${column}`] ??= { attached: 0, missing: 0 }); m[k]++; };
  for (const column of names) {
    const filename = String(row[column]).trim();
    const dir = LEGACY_DIR[`${site.code}.${table}.${column}`];
    const file = dir ? await fetchFile(site, dir + encodeURIComponent(filename)) : null;
    if (file?.buffer?.length) {
      const { id: fileId, created } = await uploadOnce(ctx, file.buffer, imageMime(file, filename), folder);
      r.attached_files++;
      by(column, 'attached');
      if (created) r.uploaded_files++;
      return fileId;
    }
    tried.push({ column, filename, url: dir ? dir + filename : 'no legacy folder known' });
  }
  r.missing_files++;
  by(tried.map((t) => t.column).join(' | '), 'missing');
  report.missing.push({ site: site.code, table, legacy_id: id, column: tried.map((t) => t.column).join(' | '), filename: tried.map((t) => t.filename).join(' | '), url: tried[0].url });
  return undefined;
}
