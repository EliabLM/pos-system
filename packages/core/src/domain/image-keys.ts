/**
 * Keys of stored images (ADR 0005). The server generates them, never the
 * client: `<organizationId>/products/<uuid>.webp`. The charset blocks path
 * traversal (`..`, absolute paths, backslashes, encoded separators) before any
 * storage sees a key, and the shape is the only one that exists, so a public
 * read can never reach anything else in the bucket.
 */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.webp$/;

export const PRODUCT_IMAGE_FOLDER = 'products';

/** True for a key with the shape of a product image: `<organization>/products/<name>.webp`. */
export function isValidKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.length === 0 || key.length > 512) return false;
  const parts = key.split('/');
  if (parts.length !== 3) return false;
  const [organization, folder, fileName] = parts as [string, string, string];
  return SEGMENT.test(organization) && folder === PRODUCT_IMAGE_FOLDER && FILE_NAME.test(fileName);
}

export function assertValidKey(key: string): void {
  if (!isValidKey(key)) throw new Error('Invalid storage key');
}

/** `<organizationId>/products/<id>.webp`: every image is namespaced by organization. */
export function productImageKey(organizationId: string, id: string): string {
  const key = `${organizationId}/${PRODUCT_IMAGE_FOLDER}/${id}.webp`;
  assertValidKey(key);
  return key;
}

/** True when `key` is a product image that belongs to `organizationId`. */
export function isOrgProductImageKey(key: string, organizationId: string): boolean {
  return isValidKey(key) && key.startsWith(`${organizationId}/${PRODUCT_IMAGE_FOLDER}/`);
}

/**
 * What a product stores in `image`: the path under which the web serves it
 * (`/api/images/<key>`). Kept as it was before the bucket, so old links and
 * stored values keep working; each entry turns it into its own URL.
 */
export const PRODUCT_IMAGE_PATH = '/api/images';

export const productImagePath = (key: string): string => {
  assertValidKey(key);
  return `${PRODUCT_IMAGE_PATH}/${key}`;
};

/** Inverse of `productImagePath`: the key behind a stored path, or `null`. */
export function keyFromProductImagePath(path: unknown): string | null {
  const prefix = `${PRODUCT_IMAGE_PATH}/`;
  if (typeof path !== 'string' || !path.startsWith(prefix)) return null;
  const key = path.slice(prefix.length);
  return isValidKey(key) ? key : null;
}
