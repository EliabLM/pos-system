import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { getProductDetail, listProducts } from '@pos/core/products';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { NotFoundError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';

const reference = z.object({ id: z.string(), name: z.string() });

const productShape = z.object({
    id: z.string(),
    name: z.string(),
    sku: z.string().nullable(),
    barcode: z.string().nullable(),
    salePrice: z.number().describe('Precio de venta, en pesos'),
    costPrice: z.number().optional().describe('Costo, en pesos. Solo lo recibe el propietario'),
    lossPerUnit: z
      .number()
      .nullable()
      .optional()
      .describe(
        'Precio bajo el costo: lo que se pierde por unidad (costo − precio), en pesos; `null` si no está bajo el ' +
          'costo. Solo lo recibe el propietario',
      ),
    currentStock: z.int().describe('Unidades en la organización (no por tienda)'),
    minStock: z.int().describe('Stock mínimo: en él o por debajo, el stock está bajo'),
    isActive: z.boolean(),
    imageUrl: z.string().nullable().describe('URL absoluta de la imagen, pública; `null` sin imagen'),
    description: z.string().nullable(),
    categoryId: z.string().nullable(),
    brandId: z.string().nullable(),
    unitMeasureId: z.string().nullable(),
    category: reference.nullable(),
    brand: reference.nullable(),
    unitMeasure: reference.extend({ abbreviation: z.string() }).nullable(),
    alcoholGrade: z.number().nullable().describe('Grado de alcohol (licoreras)'),
    volume: z.number().nullable().describe('Volumen (licoreras)'),
    size: z.string().nullable().describe('Talla (calzado)'),
    color: z.string().nullable().describe('Color (calzado)'),
    model: z.string().nullable().describe('Modelo (calzado)'),
    createdAt: z.string().describe('Fecha de creación (ISO 8601)'),
    updatedAt: z.string().describe('Última actualización (ISO 8601)'),
});

const product = component('Product', productShape);

export const productDetail = component('ProductDetail', productShape);

const productQuery = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca en nombre, descripción, SKU y código de barras, sin distinguir mayúsculas'),
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('active')
    .describe('Qué productos traer según su estado. El administrador siempre recibe solo los activos'),
  categoryId: z.uuid().optional().describe('Solo los productos de esta categoría'),
  brandId: z.uuid().optional().describe('Solo los productos de esta marca. Con `categoryId`, los que cumplen las dos'),
  belowCost: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      'Con `true`, solo los productos con Precio bajo el costo (activos, con costo mayor que 0 y precio menor que ' +
        'el costo), los que más pierden por unidad primero. Solo el propietario; al administrador le responde 403',
    ),
});

const listQuery = pageQuerySchema.extend(productQuery.shape);

export const withImageUrl =
  (imageUrl: (stored: string) => string) =>
  <Item extends { image: string | null; createdAt: Date; updatedAt: Date }>({ image, createdAt, updatedAt, ...item }: Item) => ({
    ...item,
    imageUrl: image ? imageUrl(image) : null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  });

export const createProductRoutes = (actors: ActorResolver, imageUrl: (stored: string) => string) => {
  const absoluteImage = withImageUrl(imageUrl);
  return [
  defineRoute({
    method: 'get',
    path: '/products',
    operationId: 'listProducts',
    tag: 'Catálogo',
    summary: 'Productos de la organización, por nombre',
    access: 'session',
    paginated: true,
    query: productQuery,
    responses: { 200: { description: 'Una página de productos', schema: pageOf('ProductPage', product) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, belowCost, ...filters } = validate(listQuery, req.query);
    const page = await listProducts(
      prisma,
      actor,
      { ...filters, belowCost: belowCost === 'true' },
      { cursor, limit },
    );
    return {
      status: 200,
      body: {
        data: page.data.map((item) => absoluteImage(item)),
        pageInfo: { nextCursor: page.nextCursor },
      },
    };
  }),
  defineRoute({
    method: 'get',
    path: '/products/:id',
    operationId: 'getProduct',
    tag: 'Catálogo',
    summary: 'Detalle de un producto de la organización',
    access: 'session',
    params: z.object({ id: z.uuid().describe('Identificador del producto') }),
    responses: { 200: { description: 'El producto', schema: productDetail } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(z.object({ id: z.uuid() }), req.params);
    const found = await getProductDetail(prisma, actor, id);
    if (!found) throw new NotFoundError('No existe ese producto');
    return { status: 200, body: absoluteImage(found) };
  }),
];
};
