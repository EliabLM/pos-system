import type { ProductImages } from '@pos/core/product-writes';
import { getStorage } from '@/lib/storage';

/** The web's product images. The storage is resolved only when there is one to look up or delete. */
export const webProductImages: ProductImages = {
  exists: (key) => getStorage().exists(key),
  delete: (key) => getStorage().delete(key),
};
