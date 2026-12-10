import { getStorage, isOrgProductImageKey, keyFromProductImagePath, type ImageStorage } from '@/lib/storage';

/** A product may only reference an image stored under its own organization. */
export function isOrgProductImageUrl(url: string | null | undefined, organizationId: string): boolean {
  if (!url) return true;
  const key = keyFromProductImagePath(url);
  return key !== null && isOrgProductImageKey(key, organizationId);
}

/** Best-effort delete; never touches keys outside `organizationId`. */
export async function deleteOrgProductImage(
  url: string | null | undefined,
  organizationId: string,
  storage?: ImageStorage
): Promise<void> {
  const key = url ? keyFromProductImagePath(url) : null;
  if (!key || !isOrgProductImageKey(key, organizationId)) return;
  try {
    // Resolved only when there is an image to delete.
    await (storage ?? getStorage()).delete(key);
  } catch (error) {
    // Do not block the main operation on a storage failure.
    console.error('Error deleting product image:', error);
  }
}
