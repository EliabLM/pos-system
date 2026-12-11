import { createWindowLimiter } from '../../domain/window-limiter.js';
import { ImageUploadError } from './upload.js';

/**
 * About what a catalogue loaded by hand needs, far below what would fill the
 * bucket or keep the server processing pictures.
 */
export const IMAGE_UPLOADS_PER_HOUR = 60;

const HOUR_MS = 60 * 60 * 1000;

export interface ImageUploadQuota {
  /** Counts one upload of the organization; throws a 429 `ImageUploadError` over the limit. */
  take(organizationId: string): void;
}

/**
 * Uploads an organization may try per hour (#384): each one is processed and
 * stores an object, used or not. The web and the API apply it with the same
 * rule; each process counts its own, in memory.
 */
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
