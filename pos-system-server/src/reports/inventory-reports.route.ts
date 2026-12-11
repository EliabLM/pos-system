import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  getInventoryRotationReport,
  getInventoryValuationReport,
  getStockMovementsReport,
  getStockStatusReport,
} from '@pos/core/inventory-reports';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';
import { readReportQuery, reportQuery, reportRange } from './report-query.js';

/**
 * Reportes de inventario (#360): the four of the web, the owner's only. The
 * numbers come from `@pos/core/inventory-reports`, the same functions the web
 * calls. Stock status and valuation are today's stock, so they take no dates.
 */
const TAG = 'Reportes';
const OWNER_ONLY = 'Solo el propietario; el administrador recibe 403';
const cop = (description: string) => z.number().describe(`${description}, en pesos colombianos (COP)`);

const productFilters = {
  categoryId: z.uuid().optional().describe('Solo los productos de esta categoría'),
  brandId: z.uuid().optional().describe('Solo los productos de esta marca'),
  productId: z.uuid().optional().describe('Solo este producto'),
};
const flag = (description: string) => z.enum(['true', 'false']).optional().describe(description);

const stockQuery = z.object({
  ...productFilters,
  lowStock: flag('`true`: solo los productos con stock bajo o agotados'),
  outOfStock: flag('`true`: solo los agotados'),
});
const valuationQuery = z.object(productFilters);
const rotationQuery = reportQuery.pick({ from: true, to: true }).extend(productFilters);
const movementsQuery = reportQuery.extend({
  storeId: z.uuid().optional().describe('Solo los movimientos de esta tienda'),
  productId: productFilters.productId,
});

const productLabels = {
  productId: z.string(),
  productName: z.string(),
  sku: z.string().nullable(),
  currentStock: z.int().describe('Stock de hoy'),
  category: z.string().nullable(),
  brand: z.string().nullable(),
  unitMeasure: z.string().nullable().describe('Abreviatura de la unidad de medida'),
};

const stockRow = component(
  'StockStatusProduct',
  z.object({
    ...productLabels,
    minStock: z.int().describe('Stock mínimo'),
    costPrice: cop('Costo actual'),
    stockValue: cop('Stock por costo'),
    status: z.enum(['OK', 'LOW', 'OUT']).describe('`OUT`: agotado. `LOW`: en el mínimo o por debajo. `OK`: por encima'),
  }),
  'Un producto con el estado de su stock',
);

const stockReport = component(
  'StockStatusReport',
  z.object({
    summary: z
      .object({
        totalProducts: z.int(),
        totalStockValue: cop('Valor del stock al costo'),
        lowStockCount: z.int().describe('Con stock bajo, sin contar los agotados'),
        outOfStockCount: z.int().describe('Agotados'),
        averageStockLevel: z.number().describe('Unidades en stock por producto, en promedio'),
      })
      .describe('De los productos que pasan los filtros'),
    data: z.array(stockRow).describe('Productos activos, por nombre'),
    alerts: z.array(stockRow).describe('Los agotados y después los de stock bajo'),
  }),
  'Estado del stock de hoy',
);

const valuationReport = component(
  'InventoryValuationReport',
  z.object({
    summary: z.object({
      totalInventoryValue: cop('Valor del stock al costo'),
      totalProducts: z.int(),
      valueByCategory: z.record(z.string(), z.number()).describe('Valor en COP por nombre de categoría'),
      valueByBrand: z.record(z.string(), z.number()).describe('Valor en COP por nombre de marca'),
    }),
    data: z
      .array(z.object({ ...productLabels, costPrice: cop('Costo actual'), totalValue: cop('Stock por costo') }))
      .describe('Productos activos, del de mayor valor al de menor'),
  }),
  'Valorización del inventario de hoy',
);

const rotationReport = component(
  'InventoryRotationReport',
  z.object({
    summary: z.object({
      averageRotationRate: z.number().describe('Rotación anual promedio de los productos'),
      fastMovingCount: z.int().describe('Con rotación de 10 o más'),
      slowMovingCount: z.int().describe('Con ventas y rotación menor de 10'),
      noMovementCount: z.int().describe('Sin ventas en el rango'),
    }),
    data: z
      .array(
        z.object({
          ...productLabels,
          totalSold: z.int().describe('Unidades vendidas en el rango'),
          daysInInventory: z.int().describe('365 dividido por la rotación; 0 sin ventas'),
          rotationRate: z
            .number()
            .describe('Veces al año que se vende el inventario promedio (stock de hoy más lo vendido, entre 2), al ritmo del rango'),
          classification: z.enum(['A', 'B', 'C']).describe('A: 10 o más. B: 5 o más. C: menos de 5'),
        }),
      )
      .describe('Productos activos, del de mayor rotación al de menor'),
  }),
  'Rotación del inventario en el rango, en todas las tiendas',
);

const movementsReport = component(
  'StockMovementsReport',
  z.object({
    summary: z
      .object({
        totalMovements: z.int(),
        totalIn: z.int().describe('Unidades de las entradas'),
        totalOut: z.int().describe('Unidades de las salidas'),
        totalAdjustments: z.int().describe('Suma de las cantidades de los ajustes (cada una es el stock que dejó)'),
      })
      .describe('De todos los movimientos del rango'),
    data: z
      .array(
        z.object({
          movementId: z.string(),
          productId: z.string(),
          productName: z.string(),
          type: z.enum(['IN', 'OUT', 'ADJUSTMENT']).describe('Entrada, salida o ajuste'),
          quantity: z.int().describe('Unidades que entraron o salieron; en un ajuste, el stock que dejó'),
          previousStock: z.int(),
          newStock: z.int(),
          reason: z.string().describe('Vacío si no se anotó'),
          date: z.iso.datetime().describe('Cuándo se hizo (ISO 8601, en UTC)'),
          userName: z.string().describe('Quién lo hizo; `Sistema` si no quedó nadie'),
        }),
      )
      .describe('Los 1.000 más recientes, del más nuevo al más antiguo'),
  }),
  'Movimientos de inventario del rango',
);

export const createInventoryReportRoutes = (actors: ActorResolver) => {
  /** First await of every handler: the tenant the actor opens reaches the queries (#26). */
  const owner = (req: Parameters<typeof fromNodeHeaders>[0]) =>
    actors.requireActor(fromNodeHeaders(req), { roles: ['OWNER'] });

  return [
    defineRoute({
      method: 'get',
      path: '/reports/inventory/stock-status',
      operationId: 'getStockStatusReport',
      tag: TAG,
      summary: `Estado del stock: cada producto frente a su mínimo, con alertas. ${OWNER_ONLY}`,
      access: 'session',
      query: stockQuery,
      responses: { 200: { description: 'El reporte', schema: stockReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const { lowStock, outOfStock, ...query } = validate(stockQuery, req.query);
      const body = await getStockStatusReport(prisma, actor, {
        ...query,
        lowStock: lowStock === 'true',
        outOfStock: outOfStock === 'true',
      });
      return { status: 200, body };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/inventory/valuation',
      operationId: 'getInventoryValuationReport',
      tag: TAG,
      summary: `Valorización: cuánto vale el stock al costo, por producto, categoría y marca. ${OWNER_ONLY}`,
      access: 'session',
      query: valuationQuery,
      responses: { 200: { description: 'El reporte', schema: valuationReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = validate(valuationQuery, req.query);
      return { status: 200, body: await getInventoryValuationReport(prisma, actor, query) };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/inventory/rotation',
      operationId: 'getInventoryRotationReport',
      tag: TAG,
      summary: `Rotación: qué tan rápido se vende cada producto, con clasificación ABC. ${OWNER_ONLY}`,
      access: 'session',
      query: rotationQuery,
      responses: { 200: { description: 'El reporte', schema: rotationReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const { from, to, ...filters } = readReportQuery(rotationQuery, req.query);
      const body = await getInventoryRotationReport(prisma, actor, { ...filters, startDate: from, endDate: to });
      return { status: 200, body };
    }),
    defineRoute({
      method: 'get',
      path: '/reports/inventory/movements',
      operationId: 'getStockMovementsReport',
      tag: TAG,
      summary: `Movimientos de inventario del rango y sus totales por tipo. ${OWNER_ONLY}`,
      access: 'session',
      query: movementsQuery,
      responses: { 200: { description: 'El reporte', schema: movementsReport } },
    }).handle(async (req) => {
      const actor = await owner(req.headers);
      const query = readReportQuery(movementsQuery, req.query);
      const report = await getStockMovementsReport(prisma, actor, { ...reportRange(query), productId: query.productId });
      return {
        status: 200,
        body: { summary: report.summary, data: report.data.map((row) => ({ ...row, date: row.date.toISOString() })) },
      };
    }),
  ];
};
