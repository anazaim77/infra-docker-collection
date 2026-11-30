// Content types with a `sites` relation (cms F14). Copy of SITE_TYPES in src/utils/site-sync.ts (that file imports server-only code, so the admin bundle cannot); site-filter-query.test.ts fails if they drift.
export const SITE_TYPES = [
  'api::achievement.achievement', 'api::album.album', 'api::banner.banner', 'api::blog-category.blog-category', 'api::blog.blog', 'api::book.book',
  'api::consultation-library-category.consultation-library-category', 'api::consultation-library.consultation-library', 'api::news-category.news-category',
  'api::news-item.news-item', 'api::page.page', 'api::partner.partner', 'api::publisher.publisher', 'api::question-answer.question-answer',
  'api::question.question', 'api::video-category.video-category', 'api::video-episode.video-episode', 'api::video-program.video-program',
];
