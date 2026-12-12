import type { ProductImages } from '@pos/core/product-writes';
import { getStorage } from '@/lib/storage';

export const webProductImages: ProductImages = {
  exists: (key) => getStorage().exists(key),
  delete: (key) => getStorage().delete(key),
};
