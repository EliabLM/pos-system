import { z } from 'zod';
import { businessDayKey, businessDayStart } from '@pos/core/business-day';
import { prisma } from '@pos/core/db';
import { findSalesStore, getSalesTotals } from '@pos/core/sales-day';
import { listSales, type SaleListItem } from '@pos/core/sale-queries';
import { bogotaDay, bogotaIso, bogotaClock, cop } from '../format.js';
import { defineTool } from '../tool.js';
import { MORE_RESULTS, nextCursor, pageInput } from './paging.js';

const STATUS_LABEL = { PAID: 'pagada', CREDIT: 'a crédito', CANCELLED: 'anulada' } as const;

// OVERDUE is an old stored status of a venta a crédito.
const statusOf = (sale: SaleListItem): keyof typeof STATUS_LABEL =>
  sale.status === 'PAID' || sale.status === 'CANCELLED' ? sale.status : 'CREDIT';

const customerName = (sale: SaleListItem) =>
  sale.customer ? `${sale.customer.firstName} ${sale.customer.lastName}`.trim() : null;

const sale = z.object({
  saleNumber: z.string(),
  time: z.string().describe('Hora de Bogotá (ISO 8601 con -05:00)'),
  store: z.string(),
  seller: z.string(),
  customer: z.string().nullable(),
  status: z.enum(['PAID', 'CREDIT', 'CANCELLED']).describe('Pagada, a crédito o anulada'),
  total: z.number().describe('COP'),
  balance: z.number().describe('Lo que falta por cobrar, en COP'),
});

export const salesTodayTool = defineTool({
  name: 'ventas_de_hoy',
  title: 'Ventas de hoy',
  description:
    'Dice cuánto se ha vendido hoy: el total, cuánto entró por cada medio de pago, cuánto quedó a crédito y la ' +
    'lista de ventas, de la más reciente a la más antigua. Úsala cuando pregunten cuánto llevan hoy. El ' +
    'administrador ve solo su tienda; el propietario ve todas, o la que nombre en `store`. Los abonos a ventas ' +
    'de días anteriores no están aquí.',
  access: 'read',
  input: z.object({
    store: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe('Nombre de una tienda, solo si la persona pide una; sin él, todas las que puede ver'),
    ...pageInput({ defaultSize: 20, maxSize: 50 }),
  }),
  output: z.object({
    date: z.string().describe('El día, en Colombia (AAAA-MM-DD)'),
    store: z.string().nullable().describe('La tienda de las cifras; `null` si son todas'),
    total: z.number().describe('Total vendido en COP, sin las anuladas'),
    salesCount: z.number().describe('Cuántas ventas suman ese total'),
    byPaymentMethod: z
      .array(z.object({ method: z.string(), amount: z.number().describe('COP') }))
      .describe('Lo cobrado de las ventas de hoy, por medio de pago'),
    onCredit: z.number().describe('Lo vendido hoy que está por cobrar, en COP'),
    sales: z.array(sale).describe('Las ventas del día, anuladas incluidas'),
    nextCursor,
  }),
  run: async ({ actor }, { store: storeName, limit, cursor }) => {
    const date = businessDayKey(new Date());
    const store = await findSalesStore(prisma, actor, storeName);
    const filters = { from: date, to: date, storeId: store?.id };
    const totals = await getSalesTotals(prisma, actor, filters);
    const page = await listSales(prisma, actor, filters, { cursor, limit });

    const byPaymentMethod = totals.byPaymentMethod.map(({ method, amount }) => ({ method, amount: amount.toNumber() }));
    const sales = page.data.map((found) => ({
      saleNumber: found.saleNumber,
      time: bogotaIso(found.saleDate),
      store: found.store.name,
      seller: found.seller.name,
      customer: customerName(found),
      status: statusOf(found),
      total: found.total.toNumber(),
      balance: found.balance.toNumber(),
    }));
    const total = totals.total.toNumber();
    const onCredit = totals.onCredit.toNumber();

    const where = store ? ` en ${store.name}` : '';
    const lines = [`${bogotaDay(businessDayStart(date))}${where}.`];
    if (totals.count === 0) {
      lines.push('Hoy no llevas ventas.');
    } else {
      lines.push(
        `Hoy llevas ${cop(total)} en ${totals.count} ${totals.count === 1 ? 'venta' : 'ventas'}.`,
        ...byPaymentMethod.map(({ method, amount }) => `- ${method}: ${cop(amount)}`),
        ...(onCredit > 0 ? [`- A crédito, por cobrar: ${cop(onCredit)}`] : []),
      );
    }
    if (page.data.length > 0) {
      lines.push(
        'Ventas:',
        ...page.data.map((found) => {
          const customer = customerName(found);
          return (
            `- ${bogotaClock(found.saleDate)}, ${found.saleNumber}: ${cop(found.total.toNumber())} ` +
            `${STATUS_LABEL[statusOf(found)]}${customer ? `, ${customer}` : ''}${store ? '' : ` (${found.store.name})`}`
          );
        }),
        ...(page.nextCursor ? [MORE_RESULTS] : []),
      );
    }

    return {
      text: lines.join('\n'),
      data: {
        date,
        store: store?.name ?? null,
        total,
        salesCount: totals.count,
        byPaymentMethod,
        onCredit,
        sales,
        nextCursor: page.nextCursor,
      },
    };
  },
});
