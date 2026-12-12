const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.webp$/;

export const PRODUCT_IMAGE_FOLDER = 'products';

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

export function productImageKey(organizationId: string, id: string): string {
  const key = `${organizationId}/${PRODUCT_IMAGE_FOLDER}/${id}.webp`;
  assertValidKey(key);
  return key;
}

export function isOrgProductImageKey(key: string, organizationId: string): boolean {
  return isValidKey(key) && key.startsWith(`${organizationId}/${PRODUCT_IMAGE_FOLDER}/`);
}

export const PRODUCT_IMAGE_PATH = '/api/images';

export const productImagePath = (key: string): string => {
  assertValidKey(key);
  return `${PRODUCT_IMAGE_PATH}/${key}`;
};

export function keyFromProductImagePath(path: unknown): string | null {
  const prefix = `${PRODUCT_IMAGE_PATH}/`;
  if (typeof path !== 'string' || !path.startsWith(prefix)) return null;
  const key = path.slice(prefix.length);
  return isValidKey(key) ? key : null;
}
