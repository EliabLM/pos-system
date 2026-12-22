import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  IMAGE_CACHE_CONTROL,
  IMAGE_UPLOADS_PER_HOUR,
  createImageUploadQuota,
  imageEtag,
  isOrgProductImageKey,
  isValidKey,
  productImagePath,
  readUploadedImage,
  uploadProductImage,
  type ImageStorage,
} from '@pos/core/images';
import { discardUnusedProductImage } from '@pos/core/product-writes';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { NotFoundError, UnavailableError } from '../shared/domain/errors.js';

const imageUpload = component(
  'ImageUpload',
  z.object({
    key: z.string().describe('Clave de la imagen: `<organización>/products/<uuid>.webp`, generada por el servidor'),
    url: z.string().describe('URL absoluta y pública con que la API sirve la imagen'),
  }),
);

export interface ImageRoutesOptions {
  storage: ImageStorage | null;
  maxBytes: number;
  imageUrl: (key: string) => string;
  uploadsPerHour: number;
}

const NOT_CONFIGURED = 'El almacenamiento de imágenes no está configurado';

const keyOf = (req: Request): string => {
  const parts: unknown = req.params.key;
  return Array.isArray(parts) ? parts.join('/') : String(parts);
};

const uploadRequest = (req: Request) => ({
  headers: fromNodeHeaders(req.headers),
  body: Readable.toWeb(req) as NodeReadableStream<Uint8Array> as unknown as ReadableStream<Uint8Array>,
});

export const createImageRoutes = (actors: ActorResolver, options: ImageRoutesOptions) => {
  const quota = createImageUploadQuota(options.uploadsPerHour);
  return [
  defineRoute({
    method: 'post',
    path: '/images',
    operationId: 'uploadImage',
    tag: 'Catálogo',
    summary: `Subir la imagen de un producto (solo el propietario; ${IMAGE_UPLOADS_PER_HOUR} por hora y organización, después 429)`,
    access: 'session',
    upload: {
      field: 'file',
      description: 'JPG, PNG o WebP, reconocido por su contenido. Se guarda en WebP de 1600 px como máximo y menos de 400 KB',
    },
    problems: [400, 411, 413, 415, 503],
    responses: { 201: { description: 'La imagen guardada', schema: imageUpload } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    if (!options.storage) throw new UnavailableError(NOT_CONFIGURED);
    quota.take(actor.organizationId);
    const input = await readUploadedImage(uploadRequest(req), options.maxBytes);
    const { key } = await uploadProductImage(options.storage, actor, input, options.maxBytes);
    return { status: 201, body: { key, url: options.imageUrl(key) } };
  }),
  defineRoute({
    method: 'get',
    path: '/images/*key',
    operationId: 'getImage',
    tag: 'Catálogo',
    summary: 'Una imagen de producto. Pública: su clave lleva un UUID imposible de adivinar',
    access: 'public',
    params: z.object({
      key: z.string().describe('Clave de la imagen, con sus `/`: `<organización>/products/<uuid>.webp`'),
    }),
    problems: [503],
    responses: {
      200: { description: 'La imagen, con caché inmutable', mediaType: 'image/webp' },
      304: { description: 'La copia que ya tiene el cliente sigue valiendo (`If-None-Match`)', empty: true },
    },
  }).handle(async (req) => {
    const key = keyOf(req);
    if (!isValidKey(key)) throw new NotFoundError('No existe esa imagen');
    if (!options.storage) throw new UnavailableError(NOT_CONFIGURED);
    const image = await options.storage.get(key);
    if (!image) throw new NotFoundError('No existe esa imagen');

    const etag = imageEtag(key);
    const headers = {
      'cache-control': IMAGE_CACHE_CONTROL,
      etag,
      'cross-origin-resource-policy': 'cross-origin',
      'content-security-policy': "default-src 'none'",
    };
    if (req.headers['if-none-match'] === etag) return { status: 304, body: undefined, headers };
    return { status: 200, body: image.data, headers: { ...headers, 'content-type': 'image/webp' } };
  }),
  defineRoute({
    method: 'delete',
    path: '/images/*key',
    operationId: 'discardImage',
    tag: 'Catálogo',
    summary: 'Descartar una imagen recién subida (solo el propietario). Si un producto ya la usa, no la borra',
    access: 'session',
    params: z.object({
      key: z.string().describe('Clave de la imagen, con sus `/`: `<organización>/products/<uuid>.webp`'),
    }),
    problems: [404, 503],
    responses: { 204: { description: 'La imagen ya no está guardada sin uso', empty: true } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });
    if (!options.storage) throw new UnavailableError(NOT_CONFIGURED);
    const key = keyOf(req);
    if (!isValidKey(key) || !isOrgProductImageKey(key, actor.organizationId)) {
      throw new NotFoundError('No existe esa imagen');
    }
    await discardUnusedProductImage(prisma, actor, productImagePath(key), options.storage);
    return { status: 204, body: undefined };
  }),
];
};
