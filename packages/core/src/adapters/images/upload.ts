import { randomUUID } from 'node:crypto';
import { ActorError, type Actor } from '../../domain/actor.js';
import { productImageKey } from '../../domain/image-keys.js';
import {
  ImageTooManyPixelsError,
  MAX_INPUT_MEGAPIXELS,
  detectImageType,
  processProductImage,
} from './product-image.js';
import { WEBP, type ImageStorage } from './storage.js';

export type ImageUploadStatus = 400 | 411 | 413 | 415 | 422 | 429;

/** An upload that cannot be stored. Each entry turns it into its own answer; the message is for the person. */
export class ImageUploadError extends Error {
  constructor(
    readonly status: ImageUploadStatus,
    message: string,
    /** With a 429: when the quota frees up. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ImageUploadError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const tooLarge = (maxBytes: number) =>
  new ImageUploadError(413, `La imagen supera el máximo de ${Math.round(maxBytes / 1024 / 1024)} MB`);

// multipart framing overhead allowed on top of the file size limit
const MULTIPART_OVERHEAD = 64 * 1024;

/** Reads the body, aborting as soon as it exceeds `limit` bytes. */
async function readBodyWithLimit(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return new Uint8Array(new ArrayBuffer(0));
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** What an entry hands over of the request: a web `Request` fits. */
export interface UploadRequest {
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}

/**
 * The file of a multipart upload with a single `file` field. Requires a
 * declared length (no unbounded chunked bodies), rejects early and reads with
 * a hard cap in case the declared length is wrong.
 */
export async function readUploadedImage(request: UploadRequest, maxBytes: number): Promise<Buffer> {
  const bodyLimit = maxBytes + MULTIPART_OVERHEAD;
  const lengthHeader = request.headers.get('content-length');
  const declared = lengthHeader === null ? NaN : Number(lengthHeader);
  if (!Number.isFinite(declared) || declared < 0) throw new ImageUploadError(411, 'Falta Content-Length');
  if (declared > bodyLimit) throw tooLarge(maxBytes);

  const body = await readBodyWithLimit(request.body, bodyLimit);
  if (!body) throw tooLarge(maxBytes);

  let file: FormDataEntryValue | null;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    file = (await new Response(body, { headers: { 'content-type': contentType } }).formData()).get('file');
  } catch {
    throw new ImageUploadError(400, 'Solicitud inválida');
  }
  if (!file || typeof file === 'string') throw new ImageUploadError(400, 'Falta el archivo');
  if (file.size > maxBytes) throw tooLarge(maxBytes);
  return Buffer.from(await file.arrayBuffer());
}

/**
 * Stores the image of a product (#347). Only the owner uploads, and only
 * under its organization: the key is generated here, so the client never
 * chooses a path. The image is checked by its content (JPEG, PNG or WebP),
 * normalized to WebP and stored; returns its key.
 */
export async function uploadProductImage(
  storage: ImageStorage,
  actor: Pick<Actor, 'organizationId' | 'role'>,
  input: Buffer,
  maxBytes: number,
): Promise<{ key: string }> {
  if (actor.role !== 'OWNER') throw new ActorError('FORBIDDEN');
  if (input.length > maxBytes) throw tooLarge(maxBytes);
  if (!detectImageType(input)) throw new ImageUploadError(415, 'Formato no permitido. Usa JPG, PNG o WebP');

  let output: Buffer;
  try {
    output = await processProductImage(input);
  } catch (error) {
    if (error instanceof ImageTooManyPixelsError) {
      throw new ImageUploadError(422, `La imagen supera el máximo de ${MAX_INPUT_MEGAPIXELS} megapíxeles`);
    }
    throw new ImageUploadError(422, 'No se pudo procesar la imagen');
  }

  const key = productImageKey(actor.organizationId, randomUUID());
  await storage.put(key, output, WEBP);
  return { key };
}
