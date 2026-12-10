import type { ProductImages } from '@pos/core/product-writes';
import { getStorage } from '@/lib/storage';

/** Where the web deletes product images from. Resolved only when there is one to delete. */
export const webProductImages: ProductImages = {
  delete: (key) => getStorage().delete(key),
};
