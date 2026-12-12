export const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export const imageEtag = (key: string): string => `"${key}"`;
