// Exact port of backend src/common/utils/slug.util.ts (slugify + uniqueSlug); keep in sync.
const MAX_COUNTER = 100;
const RANDOM_SUFFIX_LENGTH = 5;

/** Lowercases, strips accents/punctuation, and hyphenates a title into a URL-safe slug. */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 240);
}

function randomSuffix(length: number): string {
  return Math.random()
    .toString(36)
    .slice(2, 2 + length);
}

/**
 * Title as-is, then title + counter (`hello-world2`, `hello-world3`, ...), then
 * after 100 tries a random suffix. Checked against `usedSlugs`.
 */
export function uniqueSlug(rawTitle: string, usedSlugs: Set<string>): string {
  const trimmed = rawTitle.trim();
  let i = 1;

  while (true) {
    let attempt = trimmed;
    if (i === 1 && trimmed !== '') {
      // use the title as-is on the first try
    } else if (i > MAX_COUNTER) {
      attempt += randomSuffix(RANDOM_SUFFIX_LENGTH);
    } else {
      attempt += String(i);
    }

    const slug = slugify(attempt);
    if (!usedSlugs.has(slug)) return slug;
    i++;
  }
}
