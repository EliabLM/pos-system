import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { Actor } from '@pos/core/actor-error';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { PRODUCT_IMAGE_PATH, type ImageStorage } from '@pos/core/images';
import { createProduct, deleteProduct, updateProduct } from '@pos/core/product-writes';
import { getProductDetail } from '@pos/core/products';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { NotFoundError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';
import { productDetail, withImageUrl } from './products.route.js';

const name = z.string().trim().min(1, 'El nombre es requerido').max(255);
const code = z.string().trim().max(255).nullish();
const shortText = z.string().trim().max(255).nullish();
const money = z.number().nonnegative().max(9_999_999_999.99);
const quantity = z.int().nonnegative().max(1_000_000_000);
const reference = (what: string) => z.uuid().nullish().describe(`Identificador ${what} de la organización`);

const fields = {
  name,
  description: z.string().trim().max(2000).nullish(),
  imageKey: z
    .string()
    .min(1)
    .max(512)
    .nullish()
    .describe('La `key` que devuelve `POST /images`, de la misma organización; `null` quita la imagen'),
  sku: code.describe('Único en la organización; vacío es sin SKU'),
  barcode: code.describe('Único en la organización; vacío es sin código de barras'),
  categoryId: reference('de la categoría'),
  brandId: reference('de la marca'),
  unitMeasureId: reference('de la unidad de medida'),
  costPrice: money.describe('Costo, en pesos'),
  salePrice: money.describe('Precio de venta, en pesos'),
  minStock: quantity.optional().describe('Stock mínimo; 0 si no se envía al crear'),
  alcoholGrade: z.number().min(0).max(100).nullish().describe('Grado de alcohol (licoreras)'),
  volume: z.number().nonnegative().max(1_000_000).nullish().describe('Volumen (licoreras)'),
  size: shortText.describe('Talla (calzado)'),
  color: shortText.describe('Color (calzado)'),
  model: shortText.describe('Modelo (calzado)'),
  isActive: z.boolean().optional().describe('`false` lo desactiva y `true` lo reactiva'),
};

const productRequest = component(
  'ProductRequest',
  z.strictObject({
    ...fields,
    currentStock: quantity
      .optional()
      .describe('Stock con que empieza; 0 si no se envía. Después solo cambia con movimientos de stock'),
  }),
);

const productChange = component(
  'UpdateProductRequest',
  z
    .strictObject({
      ...fields,
      name: name.optional(),
      costPrice: fields.costPrice.optional(),
      salePrice: fields.salePrice.optional(),
    })
    .refine((value) => Object.values(value).some((field) => field !== undefined), 'Envía lo que quieres cambiar'),
  'Lo que cambia; lo que no se envía se queda como está',
);

const productParams = z.object({ id: z.uuid().describe('Identificador del producto') });

export interface ProductWriteRoutesOptions {
  storage: ImageStorage | null;
  imageUrl: (stored: string) => string;
}

const TAG = 'Catálogo';

export const createProductWriteRoutes = (actors: ActorResolver, options: ProductWriteRoutesOptions) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), { roles: ['OWNER'] });

  const toInput = <Body extends { imageKey?: string | null | undefined }>({ imageKey, ...rest }: Body) => ({
    ...rest,
    image: imageKey && `${PRODUCT_IMAGE_PATH}/${imageKey}`,
  });

  const detail = async (actor: Actor, id: string) => {
    const found = await getProductDetail(prisma, actor, id);
    if (!found) throw new NotFoundError('No existe ese producto');
    return withImageUrl(options.imageUrl)(found);
  };

  return [
    defineRoute({
      method: 'post',
      path: '/products',
      operationId: 'createProduct',
      tag: TAG,
      summary: 'Crear un producto. Solo el propietario; 409 si el SKU o el código de barras ya existen',
      access: 'session',
      body: productRequest,
      problems: [409],
      responses: { 201: { description: 'El producto creado', schema: productDetail } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const input = validate(productRequest, req.body);
      const { id } = await createProduct(prisma, actor, toInput(input), options.storage);
      return { status: 201, body: await detail(actor, id) };
    }),
    defineRoute({
      method: 'patch',
      path: '/products/:id',
      operationId: 'updateProduct',
      tag: TAG,
      summary:
        'Editar, desactivar o reactivar un producto. Solo el propietario; un cambio de precio queda en la auditoría; 409 si el SKU o el código de barras ya existen',
      access: 'session',
      params: productParams,
      body: productChange,
      problems: [409],
      responses: { 200: { description: 'El producto como quedó', schema: productDetail } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(productParams, req.params);
      const input = validate(productChange, req.body);
      await updateProduct(prisma, actor, id, toInput(input), options.storage);
      return { status: 200, body: await detail(actor, id) };
    }),
    defineRoute({
      method: 'delete',
      path: '/products/:id',
      operationId: 'deleteProduct',
      tag: TAG,
      summary: 'Eliminar (borrado suave) un producto. Solo el propietario; 409 si tiene compras o ventas',
      access: 'session',
      params: productParams,
      problems: [409],
      responses: { 204: { description: 'Producto eliminado', empty: true } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(productParams, req.params);
      await deleteProduct(prisma, actor, id);
      return { status: 204, body: undefined };
    }),
  ];
};
