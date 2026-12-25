const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.webp$/;

export const PRODUCT_IMAGE_FOLDER = 'products';
export const PAYMENT_RECEIPT_FOLDER = 'payment-receipts';
const FOLDERS: readonly string[] = [PRODUCT_IMAGE_FOLDER, PAYMENT_RECEIPT_FOLDER];

function folderOf(key: unknown): string | null {
  if (typeof key !== 'string' || key.length === 0 || key.length > 512) return null;
  const parts = key.split('/');
  if (parts.length !== 3) return null;
  const [organization, folder, fileName] = parts as [string, string, string];
  return SEGMENT.test(organization) && FOLDERS.includes(folder) && FILE_NAME.test(fileName) ? folder : null;
}

export function isStoredImageKey(key: unknown): key is string {
  return folderOf(key) !== null;
}

export function isValidKey(key: unknown): key is string {
  return folderOf(key) === PRODUCT_IMAGE_FOLDER;
}

export function isPaymentReceiptKey(key: unknown): key is string {
  return folderOf(key) === PAYMENT_RECEIPT_FOLDER;
}

export function assertStoredImageKey(key: string): void {
  if (!isStoredImageKey(key)) throw new Error('Invalid storage key');
}

export function assertValidKey(key: string): void {
  if (!isValidKey(key)) throw new Error('Invalid storage key');
}

export function productImageKey(organizationId: string, id: string): string {
  const key = `${organizationId}/${PRODUCT_IMAGE_FOLDER}/${id}.webp`;
  assertValidKey(key);
  return key;
}

export function paymentReceiptKey(organizationId: string, id: string): string {
  const key = `${organizationId}/${PAYMENT_RECEIPT_FOLDER}/${id}.webp`;
  if (!isPaymentReceiptKey(key)) throw new Error('Invalid storage key');
  return key;
}

export function isOrgProductImageKey(key: string, organizationId: string): boolean {
  return isValidKey(key) && key.startsWith(`${organizationId}/${PRODUCT_IMAGE_FOLDER}/`);
}

export function isOrgPaymentReceiptKey(key: unknown, organizationId: string): key is string {
  return isPaymentReceiptKey(key) && key.startsWith(`${organizationId}/${PAYMENT_RECEIPT_FOLDER}/`);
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
