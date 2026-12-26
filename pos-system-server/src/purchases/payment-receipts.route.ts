import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  PRIVATE_IMAGE_CACHE_CONTROL,
  readUploadedImage,
  uploadPaymentReceiptImage,
  type ImageStorage,
  type ImageUploadQuota,
} from '@pos/core/images';
import {
  MAX_RECEIPTS_PER_PAYMENT,
  addPaymentReceipt,
  findVisiblePaymentReceiptKey,
  removePaymentReceipt,
} from '@pos/core/payment-receipts';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { NotFoundError, UnavailableError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';
import { paymentReceiptSchema, toPaymentReceipts, type ReceiptUrl } from './purchases.route.js';

export interface PaymentReceiptRoutesOptions {
  storage: ImageStorage | null;
  maxBytes: number;
  quota: ImageUploadQuota;
  receiptUrl: ReceiptUrl;
}

const TAG = 'Compras';
const OWNER = { roles: ['OWNER'] } as const;
const NOT_CONFIGURED = 'El almacenamiento de imágenes no está configurado';
const NOT_FOUND = 'No existe ese soporte';

const receiptUpload = component(
  'PaymentReceiptUpload',
  z.object({
    key: z
      .string()
      .describe('Clave de la foto: `<organización>/payment-receipts/<uuid>.webp`. Se asocia a un pago con `POST /purchases/{id}/payments/{paymentId}/receipts`'),
  }),
);

const paymentReceipts = component(
  'PaymentReceipts',
  z.object({ receipts: z.array(paymentReceiptSchema).describe('Los soportes del pago, del primero al último') }),
);

const paymentParams = z.object({
  id: z.uuid().describe('Identificador de la compra o del saldo inicial'),
  paymentId: z.uuid().describe('Identificador del pago'),
});

const receiptParams = paymentParams.extend({ receiptId: z.uuid().describe('Identificador del soporte') });

const attachRequest = component(
  'AttachPaymentReceipt',
  z.strictObject({ key: z.string().min(1).max(512).describe('La clave que devolvió `POST /payment-receipts`') }),
);

const uploadRequest = (req: Request) => ({
  headers: fromNodeHeaders(req.headers),
  body: Readable.toWeb(req) as NodeReadableStream<Uint8Array> as unknown as ReadableStream<Uint8Array>,
});

export const createPaymentReceiptRoutes = (actors: ActorResolver, options: PaymentReceiptRoutesOptions) => {
  const storageOrFail = () => {
    if (!options.storage) throw new UnavailableError(NOT_CONFIGURED);
    return options.storage;
  };
  return [
    defineRoute({
      method: 'post',
      path: '/payment-receipts',
      operationId: 'uploadPaymentReceipt',
      tag: TAG,
      summary:
        'Subir la foto de un soporte: el recibo de un pago a proveedor, el pagaré o contrato de un préstamo o el recibo de un pago de préstamo (solo el propietario). Queda privada y sin uso hasta asociarla; con la misma subida se asocia a un pago (`POST /purchases/{id}/payments/{paymentId}/receipts`), a un préstamo (`POST /loans/{id}/receipts`) o a un pago de préstamo (`POST /loans/{id}/payments/{paymentId}/receipts`); si nadie la asocia, la limpieza de imágenes la borra a las 24 horas. Comparte el tope de subidas por hora con las fotos de productos (429)',
      access: 'session',
      upload: {
        field: 'file',
        description: 'JPG, PNG o WebP, reconocido por su contenido. Se guarda en WebP de 1600 px como máximo y menos de 400 KB',
      },
      problems: [400, 411, 413, 415, 503],
      responses: { 201: { description: 'La foto guardada, todavía sin pago', schema: receiptUpload } },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      const storage = storageOrFail();
      options.quota.take(actor.organizationId);
      const input = await readUploadedImage(uploadRequest(req), options.maxBytes);
      const { key } = await uploadPaymentReceiptImage(storage, actor, input, options.maxBytes);
      return { status: 201, body: { key } };
    }),
    defineRoute({
      method: 'get',
      path: '/payment-receipts/:receiptId',
      operationId: 'getPaymentReceipt',
      tag: TAG,
      summary:
        'La foto de un soporte de pago. Solo un propietario de la organización con sesión; sin caché compartida. 404 si es de otra organización o si todos sus pagos, préstamos o pagos de préstamo están borrados',
      access: 'session',
      params: z.object({ receiptId: z.uuid().describe('Identificador del soporte') }),
      problems: [404, 503],
      responses: { 200: { description: 'La foto, que no se guarda en ninguna caché', mediaType: 'image/webp' } },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      const storage = storageOrFail();
      const { receiptId } = validate(z.object({ receiptId: z.uuid() }), req.params);
      const key = await findVisiblePaymentReceiptKey(prisma, actor, receiptId);
      const image = key ? await storage.get(key) : null;
      if (!image) throw new NotFoundError(NOT_FOUND);
      return {
        status: 200,
        body: image.data,
        headers: {
          'content-type': 'image/webp',
          'cache-control': PRIVATE_IMAGE_CACHE_CONTROL,
          'cross-origin-resource-policy': 'same-site',
          'content-security-policy': "default-src 'none'",
        },
      };
    }),
    defineRoute({
      method: 'post',
      path: '/purchases/:id/payments/:paymentId/receipts',
      operationId: 'attachPaymentReceipt',
      tag: TAG,
      summary: `Asociar a un pago la foto ya subida. Si el pago es parte de un pago repartido, la foto queda en el pago de cada compra. Repetirla no la duplica: responde 200 con lo mismo. ${MAX_RECEIPTS_PER_PAYMENT} soportes como máximo por pago (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el pago fue borrado, no es de esa compra o es de otra organización. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario`,
      access: 'session',
      params: paymentParams,
      body: attachRequest,
      problems: [409],
      responses: {
        201: { description: 'La foto quedó en el pago', schema: paymentReceipts },
        200: { description: 'La foto ya estaba en el pago', schema: paymentReceipts },
      },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      const storage = storageOrFail();
      const { id, paymentId } = validate(paymentParams, req.params);
      const { key } = validate(attachRequest, req.body);
      const change = await prisma.$transaction((tx) => addPaymentReceipt(tx, actor, id, paymentId, key, storage));
      return {
        status: change.added ? 201 : 200,
        body: { receipts: toPaymentReceipts(change.receipts, options.receiptUrl) },
      };
    }),
    defineRoute({
      method: 'delete',
      path: '/purchases/:id/payments/:paymentId/receipts/:receiptId',
      operationId: 'removePaymentReceipt',
      tag: TAG,
      summary:
        'Quitar una foto de un pago. En un pago repartido la quita solo de ese pago; en las otras compras se sigue viendo. Cuando ningún pago la tiene, se borra el archivo. El pago no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el pago o la foto no están. Solo el propietario',
      access: 'session',
      params: receiptParams,
      problems: [404],
      responses: { 200: { description: 'Los soportes que le quedan al pago', schema: paymentReceipts } },
    }).handle(async (req) => {
      const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
      const { id, paymentId, receiptId } = validate(receiptParams, req.params);
      const removal = await prisma.$transaction((tx) => removePaymentReceipt(tx, actor, id, paymentId, receiptId));
      if (removal.unusedKey && options.storage) await options.storage.delete(removal.unusedKey).catch(() => undefined);
      return { status: 200, body: { receipts: toPaymentReceipts(removal.receipts, options.receiptUrl) } };
    }),
  ];
};
