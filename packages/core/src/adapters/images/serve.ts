/** Keys are random UUIDs and never overwritten, so an image never changes. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** Strong ETag of an image: its key, which never changes content. */
export const imageEtag = (key: string): string => `"${key}"`;
