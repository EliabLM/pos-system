import { z } from 'zod';
import { getDashboardStockAlerts, MAX_STOCK_ALERTS, type DashboardStockAlert } from '@pos/core/dashboard';
import { prisma } from '@pos/core/db';
import { findSalesStore } from '@pos/core/sales-day';
import { defineTool } from '../tool.js';

/**
 * The stock alerts of the dashboard through the assistant (#364): the same list
 * as `/api/v1/dashboard/stock-alerts`. Stock belongs to the organization; the
 * daily sales, to the store the person sees.
 */
const SEVERITY_LABEL = { critical: 'crítico', warning: 'advertencia', info: 'bajo' } as const;

const alert = z.object({
  productId: z.string(),
  name: z.string(),
  sku: z.string().nullable(),
  stock: z.int().describe('Unidades disponibles'),
  minStock: z.int().describe('Stock mínimo'),
  severity: z
    .enum(['critical', 'warning', 'info'])
    .describe('`critical`: agotado o bajo el 20 % del mínimo; `warning`: bajo el 50 %; `info`: en el mínimo o menos'),
  dailySales: z.number().describe('Unidades vendidas por día en los últimos 30 días'),
  daysUntilStockout: z.int().nullable().describe('Días que faltan para agotarse a ese ritmo; `null` si no se vendió'),
});

function stockOf(row: DashboardStockAlert): string {
  if (row.currentStock <= 0) return 'agotado';
  return row.currentStock === 1 ? 'queda 1' : `quedan ${row.currentStock}`;
}

function outlookOf({ currentStock, daysUntilStockout: days }: DashboardStockAlert): string {
  if (days === null) return ' Sin ventas en los últimos 30 días.';
  if (currentStock <= 0) return '';
  if (days === 0) return ' Se agota hoy.';
  return days === 1 ? ' Se agota en un día.' : ` Se agota en unos ${days} días.`;
}

export const stockAlertsTool = defineTool({
  name: 'alertas_stock',
  title: 'Alertas de stock',
  description:
    'Productos en su stock mínimo o por debajo, los más urgentes primero, con su severidad y en cuántos días se ' +
    `agotan al ritmo de venta de los últimos 30 días (hasta ${MAX_STOCK_ALERTS}). Úsala cuando pregunten qué hay ` +
    'que pedir primero o cuándo se acaba algo. El administrador ve el ritmo de venta de su tienda; el propietario, ' +
    'el de todas, o el de la que nombre en `store`.',
  access: 'read',
  input: z.object({
    store: z.string().trim().min(1).max(100).optional().describe('Nombre de una tienda, solo si la persona pide una'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_STOCK_ALERTS)
      .default(20)
      .describe(`Cuántas traer (máximo ${MAX_STOCK_ALERTS})`),
  }),
  output: z.object({
    store: z.string().nullable().describe('La tienda de las ventas por día; `null` si son todas'),
    alerts: z.array(alert),
    alertCount: z.int().describe(`Cuántas alertas hay, hasta ${MAX_STOCK_ALERTS}`),
  }),
  run: async ({ actor }, { store: storeName, limit }) => {
    const store = await findSalesStore(prisma, actor, storeName);
    const found = await getDashboardStockAlerts(prisma, actor, { storeId: store?.id });
    const shown = found.slice(0, limit);

    const lines: string[] = [];
    if (shown.length === 0) {
      lines.push('Ningún producto está en su stock mínimo ni agotado.');
    } else {
      lines.push(
        `Alertas de stock, las más urgentes primero${store ? ` (ritmo de venta de ${store.name})` : ''}:`,
        ...shown.map(
          (row) =>
            `- ${row.productName} (${SEVERITY_LABEL[row.severity]}): ${stockOf(row)}, mínimo ${row.minStock}.` +
            outlookOf(row),
        ),
      );
      const rest = found.length - shown.length;
      if (rest > 0) lines.push(`Hay ${rest} más sin mostrar.`);
    }

    return {
      text: lines.join('\n'),
      data: {
        store: store?.name ?? null,
        alerts: shown.map((row) => ({
          productId: row.productId,
          name: row.productName,
          sku: row.sku,
          stock: row.currentStock,
          minStock: row.minStock,
          severity: row.severity,
          dailySales: row.dailySalesAverage,
          daysUntilStockout: row.daysUntilStockout,
        })),
        alertCount: found.length,
      },
    };
  },
});
