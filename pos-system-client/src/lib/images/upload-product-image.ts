import { ActorError } from '@pos/core/actor-error';
import {
  ImageUploadError,
  createImageUploadQuota,
  maxUploadBytes,
  readUploadedImage,
  uploadProductImage,
  type ImageUploadQuota,
} from '@pos/core/images';
import { productImagePath, type ImageStorage } from '@/lib/storage';

/** Minimal actor shape needed to authorize an upload. */
export type UploadActor = { organizationId: string; role: string };
export type UploadAccess = { actor: UploadActor; status?: never } | { actor?: never; status: 401 | 403 | 500 };

export type UploadDeps = {
  getActor: () => Promise<UploadAccess>;
  storage: () => ImageStorage;
  maxBytes?: number;
  /** Defaults to the one of this process, 60 per hour and organization. */
  quota?: ImageUploadQuota;
};

export type UploadResult = { status: number; body: { message: string; url?: string }; headers?: Record<string, string> };

/** The uploads of this process of the web, with the same limit as the API (#384). */
const webQuota = createImageUploadQuota();

const fail = (status: number, message: string): UploadResult => ({ status, body: { message } });

/**
 * The web's `POST /api/images`: a multipart upload with a single `file` field,
 * stored by the core's rules (owner only, key under its organization, WebP),
 * within the hourly quota of the organization.
 * Answers the path the web serves it at (`/api/images/<key>`).
 */
export async function handleProductImageUpload(request: Request, deps: UploadDeps): Promise<UploadResult> {
  const access = await deps.getActor();
  if (access.status) {
    return fail(access.status, access.status === 401 ? 'No autenticado' : access.status === 403 ? 'Acción no autorizada' : 'Error interno del servidor');
  }
  const { actor } = access;
  if (actor.role !== 'OWNER') return fail(403, 'Acción no autorizada');

  const maxBytes = deps.maxBytes ?? maxUploadBytes();
  try {
    (deps.quota ?? webQuota).take(actor.organizationId);
    const input = await readUploadedImage(request, maxBytes);
    const { key } = await uploadProductImage(
      deps.storage(),
      { organizationId: actor.organizationId, role: 'OWNER' },
      input,
      maxBytes
    );
    return { status: 201, body: { message: 'Imagen subida', url: productImagePath(key) } };
  } catch (error) {
    if (error instanceof ImageUploadError) {
      const { status, message, retryAfterSeconds } = error;
      if (retryAfterSeconds === undefined) return fail(status, message);
      return { ...fail(status, message), headers: { 'retry-after': String(retryAfterSeconds) } };
    }
    if (error instanceof ActorError) return fail(error.status, error.message);
    console.error('Error storing product image:', error);
    return fail(500, 'Error interno del servidor');
  }
}
