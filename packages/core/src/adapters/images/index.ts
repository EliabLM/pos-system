/** `@pos/core/images`: product images in Object Storage, served by the API (ADR 0005, #347). */
export {
  PRODUCT_IMAGE_FOLDER,
  PRODUCT_IMAGE_PATH,
  assertValidKey,
  isOrgProductImageKey,
  isValidKey,
  keyFromProductImagePath,
  productImageKey,
  productImagePath,
} from '../../domain/image-keys.js';
export {
  DiskImageStorage,
  FallbackImageStorage,
  MemoryImageStorage,
  WEBP,
  type ImageStorage,
  type ListableImageStorage,
  type ListedImage,
  type StoredImage,
} from './storage.js';
export { S3ImageStorage, type S3Config } from './s3-storage.js';
export { S3_VARIABLES, imageStorageFromEnv, s3ConfigFromEnv } from './config.js';
export {
  MAX_IMAGE_DIMENSION,
  MAX_INPUT_MEGAPIXELS,
  TARGET_OUTPUT_BYTES,
  detectImageType,
  maxUploadBytes,
  processProductImage,
  type DetectedImageType,
} from './product-image.js';
export { ImageUploadError, readUploadedImage, uploadProductImage, type ImageUploadStatus, type UploadRequest } from './upload.js';
export { IMAGE_CACHE_CONTROL, imageEtag } from './serve.js';
export { copyImagesToStorage, type CopySummary } from './copy.js';
export { ORPHAN_AGE_MS, sweepOrphanImages, type SweepSummary } from './sweep.js';
export { IMAGE_UPLOADS_PER_HOUR, createImageUploadQuota, type ImageUploadQuota } from './quota.js';
