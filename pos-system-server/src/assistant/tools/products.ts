import { z } from 'zod';
import { prisma } from '@pos/core/db';
import { listProducts, type ProductListItem } from '@pos/core/products';
import { cop } from '../format.js';
import { defineTool } from '../tool.js';
import { MORE_RESULTS, nextCursor, pageInput } from './paging.js';

const PAGE = pageInput({ defaultSize: 10, maxSize: 20 });

const product = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  price: z.number().describe('Precio de venta en COP'),
  cost: z.number().optional().describe('Costo en COP; solo lo recibe el propietario'),
  stock: z.number().describe('Unidades disponibles'),
  minStock: z.number().describe('Stock mínimo: en él o por debajo, el producto se está agotando'),
});

// The core only brings `costPrice` for an OWNER (#291): the tool never decides it.
const toProduct = (item: ProductListItem): z.output<typeof product> => ({
  id: item.id,
  name: item.name,
  sku: item.sku,
  barcode: item.barcode,
  price: item.salePrice,
  ...(item.costPrice !== undefined ? { cost: item.costPrice } : {}),
  stock: item.currentStock,
  minStock: item.minStock,
});

const money = (item: z.output<typeof product>) =>
  `Precio: ${cop(item.price)}.${item.cost === undefined ? '' : ` Costo: ${cop(item.cost)}.`}`;

const lines = (heading: string, rows: string[], more: string | null) =>
  [heading, ...rows, ...(more ? [MORE_RESULTS] : [])].join('\n');

export const searchProductsTool = defineTool({
  name: 'buscar_productos',
  title: 'Buscar productos',
  description:
    'Busca productos a la venta por nombre, descripción, SKU o código de barras y devuelve su precio y stock ' +
    '(y el costo, solo si quien pregunta es el propietario). Úsala cuando pregunten por un precio, si hay ' +
    'existencias o cuál producto es. Si hay varios parecidos, muestra hasta 3 y pregunta cuál.',
  access: 'read',
  input: z.object({
    search: z.string().trim().min(1).max(100).describe('Parte del nombre, el SKU o el código de barras'),
    ...PAGE,
  }),
  output: z.object({ products: z.array(product), nextCursor }),
  run: async ({ actor }, { search, limit, cursor }) => {
    const page = await listProducts(prisma, actor, { search }, { cursor, limit });
    const products = page.data.map(toProduct);
    const text =
      products.length === 0
        ? `No encontré productos a la venta con «${search}».`
        : lines(
            `Productos con «${search}»:`,
            products.map(
              (item) =>
                `- ${item.name}${item.sku ? ` (SKU ${item.sku})` : ''}: stock ${item.stock}. ${money(item)}`,
            ),
            page.nextCursor,
          );
    return { text, data: { products, nextCursor: page.nextCursor } };
  },
});

const lowStockProduct = product.extend({ outOfStock: z.boolean().describe('Agotado: no quedan unidades') });

export const lowStockTool = defineTool({
  name: 'productos_por_agotarse',
  title: 'Productos por agotarse',
  description:
    'Lista los productos a la venta cuyo stock está en el mínimo o por debajo, incluidos los agotados, por ' +
    'nombre, con su precio. Úsala cuando pregunten qué se está acabando. Para saber qué pedir primero o en cuántos ' +
    'días se agota, usa `alertas_stock`.',
  access: 'read',
  input: z.object({ ...pageInput({ defaultSize: 20, maxSize: 50 }) }),
  output: z.object({ products: z.array(lowStockProduct), nextCursor }),
  run: async ({ actor }, { limit, cursor }) => {
    const page = await listProducts(prisma, actor, { lowStock: true }, { cursor, limit });
    const products = page.data.map((item) => ({ ...toProduct(item), outOfStock: item.currentStock <= 0 }));
    const text =
      products.length === 0
        ? 'Ningún producto está en su stock mínimo ni agotado.'
        : lines(
            'Productos por agotarse:',
            products.map(
              (item) =>
                `- ${item.name}: ${item.outOfStock ? 'agotado' : `quedan ${item.stock}`} (mínimo ${item.minStock}). ` +
                money(item),
            ),
            page.nextCursor,
          );
    return { text, data: { products, nextCursor: page.nextCursor } };
  },
});
