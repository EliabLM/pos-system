import { createWindowLimiter } from '../../domain/window-limiter.js';
import { ImageUploadError } from './upload.js';

export const IMAGE_UPLOADS_PER_HOUR = 60;

const HOUR_MS = 60 * 60 * 1000;

export interface ImageUploadQuota {
  take(organizationId: string): void;
}

export function createImageUploadQuota(perHour = IMAGE_UPLOADS_PER_HOUR): ImageUploadQuota {
  const uploads = createWindowLimiter(perHour, HOUR_MS);
  return {
    take(organizationId) {
      const over = uploads.hit(organizationId);
      if (over) {
        throw new ImageUploadError(
          429,
          `Se alcanzó el límite de ${perHour} imágenes por hora. Espera antes de subir otra`,
          over.retryAfterSeconds,
        );
      }
    },
  };
}
