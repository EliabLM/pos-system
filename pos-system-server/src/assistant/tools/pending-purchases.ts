import { z } from 'zod';
import type { Actor } from '@pos/core/actor-error';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { findPurchase, listPurchases, type PurchaseWithRelations } from '@pos/core/purchases';
import { bogotaDay, bogotaIso, cop } from '../format.js';
import { defineTool } from '../tool.js';
import { MORE_RESULTS, nextCursor, pageInput } from './paging.js';

/**
 * Compras pendientes (GLOSSARY.md) through the assistant (#364): what the owner
 * ordered and has not received, as `/api/v1/purchases?status=PENDING`.
 */
const OWNER_ONLY = 'Las compras a proveedores son solo para el propietario.';

/** Items the text names per purchase; the data brings them all. */
const ITEMS_IN_TEXT = 10;

const purchase = z.object({
  id: z.string(),
  purchaseNumber: z.string(),
  date: z.string().describe('Fecha de la compra, hora de Bogotá (ISO 8601 con -05:00)'),
  supplier: z.string().describe('Proveedor'),
  total: z.number().describe('COP'),
  items: z.array(
    z.object({
      product: z.string(),
      quantity: z.int(),
      unitCost: z.number().describe('COP'),
      subtotal: z.number().describe('COP'),
    }),
  ),
});

const toPurchase = (found: PurchaseWithRelations): z.output<typeof purchase> => ({
  id: found.id,
  purchaseNumber: found.purchaseNumber,
  date: bogotaIso(found.purchaseDate),
  supplier: found.supplier.name,
  total: found.total.toNumber(),
  items: found.purchaseItems.map((item) => ({
    product: item.product.name,
    quantity: item.quantity,
    unitCost: item.unitPrice.toNumber(),
    subtotal: item.subtotal.toNumber(),
  })),
});

function lineOf(found: PurchaseWithRelations): string {
  const { supplier, total, purchaseNumber, items } = toPurchase(found);
  const named = items.slice(0, ITEMS_IN_TEXT).map((item) => `${item.quantity} × ${item.product}`);
  const rest = items.length - named.length;
  return (
    `- ${supplier}: ${cop(total)} (${purchaseNumber}, del ${bogotaDay(found.purchaseDate)}). ` +
    `${named.join(', ')}${rest > 0 ? ` y ${rest} productos más` : ''}.`
  );
}

/** The page of the list, each purchase with its items. */
async function pendingPage(actor: Actor, page: { cursor?: string | undefined; limit: number }) {
  const list = await listPurchases(prisma, actor, { status: 'PENDING' }, page);
  const found = await Promise.all(list.data.map((row) => findPurchase(prisma, actor, row.id)));
  // One deleted between both reads is no longer there to show.
  return { data: found.filter((row) => row !== null), nextCursor: list.nextCursor };
}

export const pendingPurchasesTool = defineTool({
  name: 'compras_pendientes',
  title: 'Compras pendientes',
  description:
    'Compras a proveedores que todavía no se han recibido, de la más reciente a la más antigua, con proveedor, ' +
    'productos y total. Úsala cuando pregunten qué falta por llegar o qué compras tienen por recibir. Recibir una ' +
    'compra se hace en la web o en la app. Solo para el propietario.',
  access: 'read',
  input: z.object({ ...pageInput({ defaultSize: 10, maxSize: 20 }) }),
  output: z.object({ purchases: z.array(purchase), nextCursor }),
  run: async ({ actor }, { limit, cursor }) => {
    if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', OWNER_ONLY);
    const page = await pendingPage(actor, { cursor, limit });
    const text =
      page.data.length === 0
        ? 'No tienes compras pendientes por recibir.'
        : ['Compras por recibir:', ...page.data.map(lineOf), ...(page.nextCursor ? [MORE_RESULTS] : [])].join('\n');
    return { text, data: { purchases: page.data.map(toPurchase), nextCursor: page.nextCursor } };
  },
});
