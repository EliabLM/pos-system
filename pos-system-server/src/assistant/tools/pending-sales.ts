import { z } from 'zod';
import { prisma } from '@pos/core/db';
import { listPendingSales, type PendingSaleRecord } from '@pos/core/pending-sales';
import { findSalesStore } from '@pos/core/sales-day';
import { bogota, bogotaIso, cop } from '../format.js';
import { defineTool } from '../tool.js';
import { MORE_RESULTS, nextCursor, pageInput } from './paging.js';

/**
 * Ventas pendientes de aprobación (GLOSSARY.md) through the assistant (#335):
 * the OWNER reads the ones that wait; an ADMIN, what happened with the ones it
 * sent. Deciding one is a write, in two steps (`preparar_aprobacion`, see
 * `operations.ts`).
 */
const STATUS_LABEL = { PENDING: 'pendiente', APPROVED: 'aprobada', REJECTED: 'rechazada', CANCELLED: 'cancelada' } as const;

const pendingSale = z.object({
  id: z.string().describe('Id de la venta pendiente, para `preparar_aprobacion`'),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']),
  requestedAt: z.string().describe('Cuándo se envió, hora de Bogotá (ISO 8601 con -05:00)'),
  requestedBy: z.string().describe('Quién la pidió'),
  store: z.string(),
  seller: z.string(),
  customer: z.string().nullable(),
  credit: z.boolean().describe('Venta a crédito'),
  total: z.number().describe('COP'),
  items: z.array(z.object({ product: z.string(), quantity: z.int(), unitPrice: z.number() })),
  payments: z.array(z.object({ method: z.string(), amount: z.number() })).describe('Pagos propuestos; no se han cobrado'),
  shortages: z
    .array(z.object({ product: z.string(), requested: z.int(), available: z.int(), missing: z.int() }))
    .describe('Lo que falta de stock ahora; vacío si ya no está pendiente'),
  saleNumber: z.string().nullable().describe('La venta en que se convirtió, si fue aprobada'),
  resolvedBy: z.string().nullable().describe('Quién la aprobó, rechazó o canceló'),
  reason: z.string().nullable().describe('Por qué se canceló'),
});

const customerName = (sale: PendingSaleRecord) =>
  sale.customer ? `${sale.customer.firstName} ${sale.customer.lastName}`.trim() : null;

const toPendingSale = (sale: PendingSaleRecord): z.output<typeof pendingSale> => ({
  id: sale.id,
  status: sale.status,
  requestedAt: bogotaIso(sale.createdAt),
  requestedBy: sale.requestedBy.name,
  store: sale.store.name,
  seller: sale.seller.name,
  customer: customerName(sale),
  credit: sale.saleStatus !== 'PAID',
  total: sale.total.toNumber(),
  items: sale.items.map((item) => ({
    product: item.product.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice.toNumber(),
  })),
  payments: sale.payments.map((payment) => ({ method: payment.paymentMethod.name, amount: payment.amount.toNumber() })),
  shortages: sale.shortages.map((item) => ({
    product: item.productName,
    requested: item.requested,
    available: item.available,
    missing: item.requested - item.available,
  })),
  saleNumber: sale.sale?.saleNumber ?? null,
  resolvedBy: sale.resolvedBy?.name ?? null,
  reason: sale.reason,
});

function lineOf(record: PendingSaleRecord): string {
  const sale = toPendingSale(record);
  const parts = [
    `- ${bogota(record.createdAt)}, ${sale.requestedBy} (${sale.store}): ` +
      `${sale.items.map((item) => `${item.quantity} × ${item.product}`).join(', ')} por ${cop(sale.total)}` +
      `${sale.credit ? ' a crédito' : ''}${sale.customer ? `, cliente ${sale.customer}` : ''}. ` +
      `Estado: ${STATUS_LABEL[sale.status]}`,
  ];
  if (sale.saleNumber) parts.push(` (venta ${sale.saleNumber})`);
  if (sale.reason) parts.push(` (${sale.reason})`);
  if (sale.shortages.length > 0) {
    parts.push(`. Falta stock: ${sale.shortages.map((item) => `${item.missing} de ${item.product}`).join('; ')}`);
  }
  parts.push(`. Id: ${sale.id}`);
  return parts.join('');
}

export const pendingSalesTool = defineTool({
  name: 'ventas_por_aprobar',
  title: 'Ventas por aprobar',
  description:
    'Ventas sin stock suficiente que un administrador envió para que el propietario las apruebe. Al propietario le ' +
    'muestra las que esperan su decisión (de todas las tiendas, o la que nombre en `store`); úsala antes de ' +
    '`preparar_aprobacion` para tomar el id. Al administrador le muestra en qué quedaron las que él envió: mientras ' +
    'no estén aprobadas no se entrega nada. De la más reciente a la más antigua.',
  access: 'read',
  input: z.object({
    status: z
      .enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'])
      .optional()
      .describe('Cuáles traer. Sin él: al propietario las pendientes; al administrador, todas las que envió'),
    store: z.string().trim().min(1).max(100).optional().describe('Nombre de una tienda, solo si la persona pide una'),
    ...pageInput({ defaultSize: 10, maxSize: 20 }),
  }),
  output: z.object({ sales: z.array(pendingSale), nextCursor }),
  run: async ({ actor }, { status, store: storeName, limit, cursor }) => {
    const owner = actor.role === 'OWNER';
    const wanted = status ?? (owner ? 'PENDING' : 'ALL');
    // An ADMIN is held to its own store, and may not name another.
    const store = await findSalesStore(prisma, actor, storeName);
    const page = await listPendingSales(
      prisma,
      actor,
      { status: wanted === 'ALL' ? undefined : wanted, storeId: store?.id },
      { cursor, limit },
    );

    const lines: string[] = [];
    if (page.data.length === 0) {
      lines.push(
        wanted === 'PENDING'
          ? 'No hay ventas esperando aprobación.'
          : owner
            ? 'No hay ventas enviadas a aprobación con ese filtro.'
            : 'No has enviado ventas a aprobación con ese filtro.',
      );
    } else {
      lines.push(owner ? 'Ventas enviadas a aprobación:' : 'Ventas que enviaste a aprobación:', ...page.data.map(lineOf));
      if (!owner && page.data.some((sale) => sale.status === 'PENDING')) {
        lines.push('Las pendientes todavía no se cobran: no entregues los productos hasta que el propietario las apruebe.');
      }
      if (page.nextCursor) lines.push(MORE_RESULTS);
    }
    return { text: lines.join('\n'), data: { sales: page.data.map(toPendingSale), nextCursor: page.nextCursor } };
  },
});
