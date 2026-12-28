import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { toBusinessDay } from '@pos/core/business-day';
import { prisma } from '@pos/core/db';
import type { ExcelReport, ReportExportFilters } from '@pos/core/report-export';
import { exportReport } from '@pos/core/report-exports';
import { defineRoute } from '../contract/route.js';
import { validate } from '../shared/infra/http/validate.js';
import { customerQuery } from './customer-reports.route.js';
import { movementsQuery, rotationQuery, stockQuery, valuationQuery } from './inventory-reports.route.js';
import { readReportQuery, reportQuery } from './report-query.js';
import {
  customersRetention,
  customersSegments,
  customersTop,
  financialCashFlow,
  financialProfitability,
  financialProfitLoss,
  inventoryMovements,
  inventoryRotation,
  inventoryStockStatus,
  inventoryValuation,
  loansList,
  payablesDebts,
  receivablesDebts,
  writtenOffDebts,
  salesByCategory,
  salesByPaymentMethod,
  salesByProduct,
  salesBySeller,
  salesDetailed,
  type ReportSheet,
  type SheetContext,
} from './report-sheets.js';
import { buildWorkbook, XLSX_MEDIA_TYPE } from './report-workbook.js';
import { categoryQuery, detailedQuery, paymentQuery } from './sales-reports.route.js';

const TAG = 'Reportes';
const OWNER_ONLY = 'Solo el propietario; el administrador recibe 403';
const MEMBERS = 'El propietario descarga todas las tiendas o la que pida; el administrador, solo la suya, aunque pida otra';
const AUDITED = 'Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo';

type Range = { from: string; to: string; storeId?: string | undefined };
type Query = Record<string, unknown>;

interface ExportDefinition<Parsed extends Query> {
  report: ExcelReport;
  path: `/${string}`;
  operationId: string;
  what: string;
  query: z.ZodObject;
  parse: (input: unknown) => Parsed;
  sheet: (context: SheetContext, query: Parsed) => Promise<ReportSheet>;
  tag?: string;
  fileSuffix?: () => string;
  members?: boolean;
}

const FILTER_KEYS = ['from', 'to', 'storeId', 'period', 'categoryId', 'brandId', 'productId', 'paymentMethodId'] as const;

const asBoolean = (value: unknown): boolean | undefined => (value === undefined ? undefined : value === 'true');

const filtersOf = (query: Query): ReportExportFilters => {
  const filters: Record<string, unknown> = {};
  for (const key of FILTER_KEYS) if (query[key] !== undefined) filters[key] = query[key];
  for (const key of ['lowStock', 'outOfStock'] as const) {
    const value = asBoolean(query[key]);
    if (value !== undefined) filters[key] = value;
  }
  return filters as ReportExportFilters;
};

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const dayInWords = (): string => {
  const [year, month, day] = toBusinessDay(new Date()).split('-');
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
};

const fileNameOf = (slug: string, query: Query, fileSuffix?: () => string): string => {
  const { from, to } = query;
  const suffix = fileSuffix ? fileSuffix() : typeof from === 'string' && typeof to === 'string' ? `${from}_${to}` : toBusinessDay(new Date());
  return `${slug}-${suffix}.xlsx`;
};

const ranged = (query: z.ZodObject) => (input: unknown): Query => readReportQuery(query as typeof reportQuery, input);
const plain = (query: z.ZodObject) => (input: unknown): Query => validate(query, input) as Query;
const rangeOf = (query: Query): Range => query as Range;

const defineExport =
  (actors: ActorResolver) =>
  <Parsed extends Query>(definition: ExportDefinition<Parsed>) =>
    defineRoute({
      method: 'get',
      path: definition.path,
      operationId: definition.operationId,
      tag: definition.tag ?? TAG,
      summary: `El Excel de ${definition.what}, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. ${AUDITED}. ${definition.members ? MEMBERS : OWNER_ONLY}`,
      access: 'session',
      query: definition.query,
      problems: [404],
      responses: {
        200: { description: `El archivo .xlsx de ${definition.what}`, mediaType: XLSX_MEDIA_TYPE },
      },
    }).handle(async (req) => {
      const actor = await actors.requireActor(
        fromNodeHeaders(req.headers),
        definition.members ? {} : { roles: ['OWNER'] },
      );
      const parsed = definition.parse(req.query);
      let slug = '';
      let query: Parsed = parsed;
      const file = await exportReport(
        prisma,
        actor,
        { report: definition.report, filters: filtersOf(parsed) },
        async (tx, filters) => {
          query = filters.storeId === undefined ? parsed : ({ ...parsed, storeId: filters.storeId } as Parsed);
          const report = await definition.sheet({ tx, actor }, query);
          slug = report.fileSlug;
          return buildWorkbook(report, new Date());
        },
      );
      return {
        status: 200 as const,
        body: file,
        headers: {
          'content-type': XLSX_MEDIA_TYPE,
          'content-disposition': `attachment; filename="${fileNameOf(slug, query, definition.fileSuffix)}"`,
        },
      };
    });

export const createLoanExcelRoutes = (actors: ActorResolver) => [
  defineExport(actors)({
    report: 'loans.list',
    path: '/loans/export',
    operationId: 'exportLoans',
    what: 'préstamos: una hoja con los préstamos y otra con sus pagos, abonos y rebajas, con las mismas cifras de la pantalla',
    tag: 'Préstamos',
    fileSuffix: dayInWords,
    query: z.object({}),
    parse: plain(z.object({})),
    sheet: (context) => loansList(context),
  }),
];

export const createReceivableExcelRoutes = (actors: ActorResolver) => {
  const query = z.object({
    storeId: z.uuid().optional().describe('Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda'),
  });
  return [
    defineExport(actors)({
      report: 'receivables.debts',
      path: '/accounts-receivable/export',
      operationId: 'exportAccountsReceivable',
      what: 'cuentas por cobrar: una fila por venta o saldo inicial con saldo y una fila Total, con las mismas cifras de la pantalla',
      tag: 'Cuentas por cobrar',
      fileSuffix: dayInWords,
      members: true,
      query,
      parse: plain(query) as (input: unknown) => Query & { storeId?: string },
      sheet: (context, filters) => receivablesDebts(context, filters.storeId),
    }),
    defineExport(actors)({
      report: 'receivables.written_off',
      path: '/accounts-receivable/written-off/export',
      operationId: 'exportWrittenOffReceivables',
      what: 'saldos perdidos: una fila por venta o saldo inicial perdido, con cliente, fecha, motivo, lo perdido y lo recuperado, y una fila Total, con las mismas cifras de la pantalla',
      tag: 'Cuentas por cobrar',
      fileSuffix: dayInWords,
      members: true,
      query,
      parse: plain(query) as (input: unknown) => Query & { storeId?: string },
      sheet: (context, filters) => writtenOffDebts(context, filters.storeId),
    }),
  ];
};

export const createReportExcelRoutes = (actors: ActorResolver) => {
  const define = defineExport(actors);

  return [
    define({
      report: 'sales.detailed',
      path: '/reports/sales/detailed/export',
      operationId: 'exportSalesDetailedReport',
      what: 'ventas detalladas',
      query: detailedQuery,
      parse: ranged(detailedQuery) as (input: unknown) => Range & { period?: 'day' | 'week' | 'month' | 'year' },
      sheet: (context, query) => salesDetailed(context, query, query.period),
    }),
    define({
      report: 'sales.by_product',
      path: '/reports/sales/by-product/export',
      operationId: 'exportSalesByProductReport',
      what: 'ventas por producto',
      query: reportQuery,
      parse: ranged(reportQuery) as (input: unknown) => Range,
      sheet: (context, query) => salesByProduct(context, rangeOf(query)),
    }),
    define({
      report: 'sales.by_category',
      path: '/reports/sales/by-category/export',
      operationId: 'exportSalesByCategoryReport',
      what: 'ventas por categoría',
      query: categoryQuery,
      parse: ranged(categoryQuery) as (input: unknown) => Range & { categoryId?: string },
      sheet: (context, query) => salesByCategory(context, query, query.categoryId),
    }),
    define({
      report: 'sales.by_payment_method',
      path: '/reports/sales/by-payment-method/export',
      operationId: 'exportSalesByPaymentMethodReport',
      what: 'ventas por método de pago',
      query: paymentQuery,
      parse: ranged(paymentQuery) as (input: unknown) => Range & { paymentMethodId?: string },
      sheet: (context, query) => salesByPaymentMethod(context, query, query.paymentMethodId),
    }),
    define({
      report: 'sales.by_seller',
      path: '/reports/sales/by-seller/export',
      operationId: 'exportSalesBySellerReport',
      what: 'ventas por vendedor',
      query: reportQuery,
      parse: ranged(reportQuery) as (input: unknown) => Range,
      sheet: (context, query) => salesBySeller(context, rangeOf(query)),
    }),
    define({
      report: 'financial.cash_flow',
      path: '/reports/financial/cash-flow/export',
      operationId: 'exportCashFlowReport',
      what: 'entradas y salidas de dinero',
      query: reportQuery,
      parse: ranged(reportQuery) as (input: unknown) => Range,
      sheet: (context, query) => financialCashFlow(context, rangeOf(query)),
    }),
    define({
      report: 'financial.profit_loss',
      path: '/reports/financial/profit-loss/export',
      operationId: 'exportProfitLossReport',
      what: 'estado de resultados',
      query: reportQuery,
      parse: ranged(reportQuery) as (input: unknown) => Range,
      sheet: (context, query) => financialProfitLoss(context, rangeOf(query)),
    }),
    define({
      report: 'financial.profitability',
      path: '/reports/financial/profitability/export',
      operationId: 'exportProfitabilityReport',
      what: 'rentabilidad',
      query: reportQuery,
      parse: ranged(reportQuery) as (input: unknown) => Range,
      sheet: (context, query) => financialProfitability(context, rangeOf(query)),
    }),
    define({
      report: 'inventory.stock_status',
      path: '/reports/inventory/stock-status/export',
      operationId: 'exportStockStatusReport',
      what: 'estado del inventario',
      query: stockQuery,
      parse: plain(stockQuery) as (input: unknown) => Query & { lowStock?: string; outOfStock?: string },
      sheet: (context, query) =>
        inventoryStockStatus(context, {
          ...query,
          lowStock: query.lowStock === 'true',
          outOfStock: query.outOfStock === 'true',
        }),
    }),
    define({
      report: 'inventory.valuation',
      path: '/reports/inventory/valuation/export',
      operationId: 'exportInventoryValuationReport',
      what: 'valorización del inventario',
      query: valuationQuery,
      parse: plain(valuationQuery),
      sheet: (context, query) => inventoryValuation(context, query),
    }),
    define({
      report: 'inventory.rotation',
      path: '/reports/inventory/rotation/export',
      operationId: 'exportInventoryRotationReport',
      what: 'rotación del inventario',
      query: rotationQuery,
      parse: ranged(rotationQuery) as (input: unknown) => Range & { categoryId?: string; brandId?: string; productId?: string },
      sheet: (context, { from, to, ...filters }) => inventoryRotation(context, { from, to }, filters),
    }),
    define({
      report: 'inventory.movements',
      path: '/reports/inventory/movements/export',
      operationId: 'exportStockMovementsReport',
      what: 'movimientos de inventario',
      query: movementsQuery,
      parse: ranged(movementsQuery) as (input: unknown) => Range & { productId?: string },
      sheet: (context, query) => inventoryMovements(context, query, query.productId),
    }),
    define({
      report: 'customers.top',
      path: '/reports/customers/top/export',
      operationId: 'exportTopCustomersReport',
      what: 'mejores clientes',
      query: customerQuery,
      parse: ranged(customerQuery) as (input: unknown) => Range,
      sheet: (context, query) => customersTop(context, rangeOf(query)),
    }),
    define({
      report: 'customers.segments',
      path: '/reports/customers/segments/export',
      operationId: 'exportCustomerSegmentsReport',
      what: 'segmentos de clientes',
      query: customerQuery,
      parse: ranged(customerQuery) as (input: unknown) => Range,
      sheet: (context, query) => customersSegments(context, rangeOf(query)),
    }),
    define({
      report: 'customers.retention',
      path: '/reports/customers/retention/export',
      operationId: 'exportCustomerRetentionReport',
      what: 'retención de clientes',
      query: customerQuery,
      parse: ranged(customerQuery) as (input: unknown) => Range,
      sheet: (context, query) => customersRetention(context, rangeOf(query)),
    }),
    define({
      report: 'payables.debts',
      path: '/accounts-payable/export',
      operationId: 'exportAccountsPayable',
      what: 'cuentas por pagar: una fila por compra o saldo inicial con saldo, con las mismas cifras de la pantalla',
      tag: 'Cuentas por pagar',
      fileSuffix: dayInWords,
      query: z.object({}),
      parse: plain(z.object({})),
      sheet: (context) => payablesDebts(context),
    }),
  ];
};
