// Import order (plan §5): site -> categories -> publisher -> book -> video-program -> video-episode -> consultation-library -> blog, news-item, page, banner, album, achievement, about -> ui-string.
// An importer is { name, sites?: ['motmaina','dr_tariq'] (default both), run(ctx) }, ctx = see run.mjs.
import site from './site.mjs';
import categories from './categories.mjs';
import publisher from './publisher.mjs';
import book from './book.mjs';
import library from './library.mjs';
import posts from './posts.mjs';
import page from './page.mjs';
import banner from './banner.mjs';
import misc from './misc.mjs';
import uiString from './ui-string.mjs';

export default [site, ...categories, publisher, book, ...library, ...posts, page, banner, ...misc, uiString];
