import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { listProducts } from '@pos/core/products';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const product = component(
  'Product',
  z.object({
    id: z.string(),
    name: z.string(),
    sku: z.string().nullable(),
    barcode: z.string().nullable(),
    salePrice: z.number().describe('Precio de venta, en pesos'),
    costPrice: z.number().optional().describe('Costo, en pesos. Solo lo recibe el propietario'),
    currentStock: z.int().describe('Unidades en la organización (no por tienda)'),
    minStock: z.int().describe('Stock mínimo: en él o por debajo, el stock está bajo'),
    isActive: z.boolean(),
    imageUrl: z.string().nullable().describe('URL absoluta de la imagen, pública; `null` sin imagen'),
  }),
);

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
});

const listQuery = pageQuerySchema.extend(productQuery.shape);

/** `webUrl`: public origin of the web, which serves the images (`/api/images/…`). */
export const createProductRoutes = (actors: ActorResolver, webUrl: string) => [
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
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listProducts(prisma, actor, filters, { cursor, limit });
    return {
      status: 200,
      body: {
        data: page.data.map(({ image, ...item }) => ({ ...item, imageUrl: image ? new URL(image, webUrl).href : null })),
        pageInfo: { nextCursor: page.nextCursor },
      },
    };
  }),
];
