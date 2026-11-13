// dr_tariq: video-program <- library, video-episode <- library_lessons. motmaina: consultation-library <- library (Thumbnail and Section_ID not carried).
// Relations (category, program) set on every locale row.
import { blank, dateOf, hasEn, idMap, isPublished, limitRows, publicId, rich, richBlank, text, upsert } from '../lib.mjs';
import { attachMedia } from '../media.mjs';
import { makeAuthorResolver } from '../authors.mjs';

const program = {
  name: 'video-program',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const all = await legacy.select(site.code, 'library', ['ID', 'Title_ar', 'Title_en', 'Content_ar', 'Content_en', 'Author', 'Category_ID', 'Order_In_List', 'Picture', 'Status', 'TimeStamp'], 'ORDER BY ID');
    const rows = limitRows(ctx, all);
    const r = report.row(site.code, 'library');
    r.source_rows = all.length;
    const cats = await idMap(ctx, 'api::video-category.video-category');
    const authorRef = ctx.authorRef ??= await makeAuthorResolver(ctx.strapi); // string `author` stays (fallback), the relation points at the Author (cms F10)
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: 'Title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const category = cats.get(x.Category_ID);
      if (!category) report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: 'Category_ID', value: x.Category_ID, reason: 'category not imported, relation left empty' });
      const image = await attachMedia(ctx, { table: 'library', row: x, id: x.ID, columns: ['Picture'], folder: 'library' });
      const o = { table: 'library', folder: 'library', legacyId: x.ID };
      await upsert(ctx, 'library', {
        uid: 'api::video-program.video-program',
        legacyId: x.ID,
        ar: { title: x.Title_ar.trim(), description: await rich(ctx, x.Content_ar, o) },
        en: hasEn(x.Title_en) || !richBlank(x.Content_en) ? { title: text(x.Title_en) ?? x.Title_ar.trim(), description: await rich(ctx, x.Content_en, o) } : null,
        shared: { public_id: publicId(ctx, x.ID), author: text(x.Author), author_ref: await authorRef(x.Author, (f, v, why) => report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: f, value: v, reason: why })), category: category ?? null, sort_order: x.Order_In_List ?? 0, ...(image && { image }) },
        date: dateOf(x.TimeStamp),
        publish: isPublished(x.Status),
      });
    }
  },
};

const episode = {
  name: 'video-episode',
  sites: ['dr_tariq'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const rows = await legacy.select(site.code, 'library_lessons', ['ID', 'Library_ID', 'Name_ar', 'Name_en', 'Description_ar', 'Description_en', 'Video_URL', 'Order_In_List', 'Status', 'Created_at'], 'ORDER BY ID');
    const r = report.row(site.code, 'library_lessons');
    r.source_rows = rows.length;
    const programs = await idMap(ctx, 'api::video-program.video-program');
    // mini migration: the first N episodes of each imported program, none of the others
    const perProgram = new Map();
    const mini = (x) => programs.has(x.Library_ID) && perProgram.set(x.Library_ID, (perProgram.get(x.Library_ID) ?? 0) + 1).get(x.Library_ID) <= ctx.limit;
    for (const x of ctx.limit ? rows.filter(mini) : rows) {
      const lossy = (field, value, reason) => report.lossy.push({ site: site.code, table: 'library_lessons', legacy_id: x.ID, field, value, reason });
      if (blank(x.Name_ar)) { r.skipped++; lossy('Name_ar', null, 'empty required title, row skipped'); continue; }
      const program = programs.get(x.Library_ID);
      if (!program) lossy('Library_ID', x.Library_ID, 'program not imported, relation left empty');
      await upsert(ctx, 'library_lessons', {
        uid: 'api::video-episode.video-episode',
        legacyId: x.ID,
        ar: { title: x.Name_ar.trim(), description: text(x.Description_ar) },
        en: hasEn(x.Name_en, x.Description_en) ? { title: text(x.Name_en) ?? x.Name_ar.trim(), description: text(x.Description_en) } : null,
        shared: { video_url: text(x.Video_URL), program: program ?? null, sort_order: x.Order_In_List ?? 0 },
        date: dateOf(x.Created_at),
        publish: isPublished(x.Status),
      });
    }
  },
};

const consultation = {
  name: 'consultation-library',
  sites: ['motmaina'],
  async run(ctx) {
    const { site, legacy, report } = ctx;
    const all = await legacy.select(site.code, 'library', ['ID', 'Title_ar', 'Title_en', 'Content_ar', 'Content_en', 'Author', 'Category_ID', 'Order_In_List', 'Picture', 'Status', 'TimeStamp'], 'ORDER BY ID');
    const rows = limitRows(ctx, all);
    const r = report.row(site.code, 'library');
    r.source_rows = all.length;
    const cats = await idMap(ctx, 'api::consultation-library-category.consultation-library-category');
    const authorRef = ctx.authorRef ??= await makeAuthorResolver(ctx.strapi); // string `author` stays (fallback), the relation points at the Author (cms F10)
    for (const x of rows) {
      if (blank(x.Title_ar)) { r.skipped++; report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: 'Title_ar', value: null, reason: 'empty required title, row skipped' }); continue; }
      const category = cats.get(x.Category_ID);
      if (!category) report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: 'Category_ID', value: x.Category_ID, reason: 'category not imported, relation left empty' });
      const cover_image = await attachMedia(ctx, { table: 'library', row: x, id: x.ID, columns: ['Picture'], folder: 'library' });
      const o = { table: 'library', folder: 'library', legacyId: x.ID };
      await upsert(ctx, 'library', {
        uid: 'api::consultation-library.consultation-library',
        legacyId: x.ID,
        ar: { title: x.Title_ar.trim(), content: await rich(ctx, x.Content_ar, o) },
        en: hasEn(x.Title_en) || !richBlank(x.Content_en) ? { title: text(x.Title_en) ?? x.Title_ar.trim(), content: await rich(ctx, x.Content_en, o) } : null,
        shared: { public_id: publicId(ctx, x.ID), author: text(x.Author), author_ref: await authorRef(x.Author, (f, v, why) => report.lossy.push({ site: site.code, table: 'library', legacy_id: x.ID, field: f, value: v, reason: why })), category: category ?? null, sort_order: x.Order_In_List ?? 0, ...(cover_image && { cover_image }) },
        date: dateOf(x.TimeStamp),
        publish: isPublished(x.Status),
      });
    }
  },
};

export default [program, episode, consultation];
