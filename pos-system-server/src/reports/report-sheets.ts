import type { Prisma } from '@pos/core/prisma/client';
import type { Actor } from '@pos/core/actor-error';
import { getPayableDebtRows } from '@pos/core/accounts-payable';
import { getReceivableExportRows } from '@pos/core/accounts-receivable';
import { receivableName, WITHOUT_CUSTOMER } from '@pos/core/receivable-figures';
import { getWrittenOffReceivables } from '@pos/core/written-off-receivables';
import { getLoanExportData, type LoanMovementKind, type LoanView } from '@pos/core/loans';
import { getBusinessType } from '@pos/core/business-config';
import { getCustomerActivityReport, getCustomerSegmentsReport, getTopCustomersReport } from '@pos/core/customer-reports';
import { getCashFlowReport, getProfitabilityReport, getProfitLossReport } from '@pos/core/financial-reports';
import {
  getInventoryRotationReport,
  getInventoryValuationReport,
  getStockMovementsReport,
  getStockStatusReport,
} from '@pos/core/inventory-reports';
import { REPORT_COLUMNS } from '@pos/core/report-columns';
import type { ExcelReport } from '@pos/core/report-export';
import {
  getDetailedSalesReport,
  getSalesByCategoryReport,
  getSalesByPaymentMethodReport,
  getSalesByProductReport,
  getSalesBySellerReport,
} from '@pos/core/sales-reports';
import { toBusinessDay } from '@pos/core/business-day';

export type Cell = string | number | Date | null;
export type SheetRow = Record<string, Cell>;
export type CellFormat = 'text' | 'cop' | 'pct' | 'int' | 'qty' | 'dec' | 'perMonth' | 'ml' | 'alcohol' | 'date';
type ColumnGroup = keyof typeof REPORT_COLUMNS;

export interface ReportSheet {
  report: ExcelReport;
  sheetName: string;
  fileSlug: string;
  headers: Record<string, string>;
  keys: string[];
  formats: Record<string, CellFormat>;
  rows: SheetRow[];
  more?: ReportSheet[];
}

export interface ReportRange {
  from: string;
  to: string;
  storeId?: string | undefined;
}

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  CREDIT: 'Crédito',
  CHECK: 'Cheque',
  OTHER: 'Otro',
};

const STOCK_STATUS_LABELS: Record<string, string> = { OUT: 'Agotado', LOW: 'Bajo Stock', OK: 'Normal' };
const ROTATION_LABELS: Record<string, string> = { A: 'Rápida', B: 'Media', C: 'Lenta' };
const MOVEMENT_LABELS: Record<string, string> = { IN: 'Entrada', OUT: 'Salida', ADJUSTMENT: 'Ajuste' };

const dayMonthYear = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

const MOVEMENT_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Bogota',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const movementDate = (date: Date): string => MOVEMENT_DATE.format(date).replace(', ', ' ');

const sheet = (
  report: ExcelReport,
  group: ColumnGroup,
  definition: {
    sheetName: string;
    fileSlug: string;
    formats?: Record<string, CellFormat>;
    keys?: string[];
    rows: SheetRow[];
  },
): ReportSheet => ({
  report,
  sheetName: definition.sheetName,
  fileSlug: definition.fileSlug,
  headers: REPORT_COLUMNS[group],
  keys: definition.keys ?? Object.keys(REPORT_COLUMNS[group]),
  formats: definition.formats ?? {},
  rows: definition.rows,
});

const inRange = ({ from, to, storeId }: ReportRange) => ({ startDate: from, endDate: to, storeId });

export interface SheetContext {
  tx: Prisma.TransactionClient;
  actor: Actor;
}

export async function salesDetailed({ tx, actor }: SheetContext, range: ReportRange, period?: 'day' | 'week' | 'month' | 'year') {
  const report = await getDetailedSalesReport(tx, actor, { ...inRange(range), period });
  return sheet('sales.detailed', 'salesDetailed', {
    sheetName: 'Ventas',
    fileSlug: 'ventas-detalladas',
    formats: { ventas: 'int', ingresos: 'cop', costo: 'cop', ganancia: 'cop', margen: 'pct' },
    rows: report.data.map((item) => ({
      periodo: dayMonthYear(item.period),
      ventas: item.salesCount,
      ingresos: item.revenue,
      costo: item.cost,
      ganancia: item.profit,
      margen: item.profitMargin,
    })),
  });
}

export async function salesByProduct({ tx, actor }: SheetContext, range: ReportRange) {
  const [products, businessType] = await Promise.all([
    getSalesByProductReport(tx, actor, inRange(range)),
    getBusinessType(tx, actor),
  ]);
  const specific =
    businessType === 'liquor_store' ? ['volumen', 'graduacion'] : businessType === 'shoe_store' ? ['talla', 'color'] : [];
  const hidden = ['volumen', 'graduacion', 'talla', 'color'].filter((key) => !specific.includes(key));
  return sheet('sales.by_product', 'salesByProduct', {
    sheetName: 'Ventas por Producto',
    fileSlug: 'ventas-por-producto',
    keys: Object.keys(REPORT_COLUMNS.salesByProduct).filter((key) => !hidden.includes(key)),
    formats: { volumen: 'ml', graduacion: 'alcohol', cantidad: 'qty', ingresos: 'cop', ganancia: 'cop', margen: 'pct' },
    rows: products.map((product) => ({
      producto: product.productName,
      categoria: product.category || 'Sin categoría',
      unidad: product.unitMeasure || '-',
      marca: product.brand || 'Sin marca',
      volumen: product.volume ? product.volume : '-',
      graduacion: product.alcoholGrade ? product.alcoholGrade : '-',
      talla: product.size || '-',
      color: product.color || '-',
      cantidad: product.quantity,
      ingresos: product.revenue,
      ganancia: product.profit,
      margen: product.profitMargin,
    })),
  });
}

export async function salesByCategory({ tx, actor }: SheetContext, range: ReportRange, categoryId?: string) {
  const categories = await getSalesByCategoryReport(tx, actor, { ...inRange(range), categoryId });
  return sheet('sales.by_category', 'salesByCategory', {
    sheetName: 'Ventas por Categoría',
    fileSlug: 'ventas-por-categoria',
    formats: { ventas: 'int', ingresos: 'cop', ganancia: 'cop', margen: 'pct', porcentaje: 'pct' },
    rows: categories.map((category) => ({
      categoria: category.categoryName,
      ventas: category.salesCount,
      ingresos: category.revenue,
      ganancia: category.profit,
      margen: category.profitMargin,
      porcentaje: category.percentage,
    })),
  });
}

export async function salesByPaymentMethod({ tx, actor }: SheetContext, range: ReportRange, paymentMethodId?: string) {
  const methods = await getSalesByPaymentMethodReport(tx, actor, { ...inRange(range), paymentMethodId });
  return sheet('sales.by_payment_method', 'salesByPayment', {
    sheetName: 'Ventas por Método de Pago',
    fileSlug: 'ventas-por-pago',
    formats: { transacciones: 'int', monto: 'cop', ticketPromedio: 'cop', porcentaje: 'pct' },
    rows: methods.map((method) => ({
      metodo: method.paymentMethodName,
      tipo: PAYMENT_TYPE_LABELS[method.paymentType] ?? method.paymentType,
      transacciones: method.transactionCount,
      monto: method.totalAmount,
      ticketPromedio: method.averageTicket,
      porcentaje: method.percentage,
    })),
  });
}

export async function salesBySeller({ tx, actor }: SheetContext, range: ReportRange) {
  const sellers = await getSalesBySellerReport(tx, actor, inRange(range));
  return sheet('sales.by_seller', 'salesBySeller', {
    sheetName: 'Ventas por Vendedor',
    fileSlug: 'ventas-por-vendedor',
    formats: { ventas: 'int', ingresos: 'cop', ticketPromedio: 'cop', articulos: 'qty' },
    rows: sellers.map((seller) => ({
      vendedor: seller.sellerName,
      ventas: seller.salesCount,
      ingresos: seller.totalRevenue,
      ticketPromedio: seller.averageTicket,
      articulos: seller.totalItems,
    })),
  });
}

export async function financialCashFlow({ tx, actor }: SheetContext, range: ReportRange) {
  const report = await getCashFlowReport(tx, actor, inRange(range));
  const { summary } = report;
  return sheet('financial.cash_flow', 'financialCashFlow', {
    sheetName: 'Entradas y salidas',
    fileSlug: 'entradas-y-salidas-de-dinero',
    formats: {
      entradas: 'cop',
      prestamos_recibidos: 'cop',
      gastos: 'cop',
      pagos_proveedores: 'cop',
      pagos_prestamos: 'cop',
      salidas: 'cop',
      neto: 'cop',
    },
    rows: [
      ...report.data.map((row) => ({
        periodo: row.period,
        entradas: row.inflows,
        prestamos_recibidos: row.loanInflows,
        gastos: row.expenseOutflows,
        pagos_proveedores: row.supplierPaymentOutflows,
        pagos_prestamos: row.loanPaymentOutflows,
        salidas: row.outflows,
        neto: row.net,
      })),
      {
        periodo: 'Total',
        entradas: summary.cashInflows,
        prestamos_recibidos: summary.loanInflows,
        gastos: summary.expenseOutflows,
        pagos_proveedores: summary.supplierPaymentOutflows,
        pagos_prestamos: summary.loanPaymentOutflows,
        salidas: summary.cashOutflows,
        neto: summary.netCashFlow,
      },
      ...summary.outflowsByMethod.map((method) => ({
        periodo: `Salidas: ${method.method}`,
        entradas: null,
        prestamos_recibidos: null,
        gastos: null,
        pagos_proveedores: null,
        pagos_prestamos: null,
        salidas: method.amount,
        neto: null,
      })),
    ],
  });
}

export async function financialProfitLoss({ tx, actor }: SheetContext, range: ReportRange) {
  const report = await getProfitLossReport(tx, actor, inRange(range));
  const { summary } = report;
  return sheet('financial.profit_loss', 'financialProfitLoss', {
    sheetName: 'Estado de Resultados',
    fileSlug: 'estado-resultados',
    formats: { ingresos: 'cop', costo: 'cop', ganancia_bruta: 'cop', gastos_operacion: 'cop', intereses_prestamos: 'cop', saldos_perdidos: 'cop', ganancia_neta: 'cop' },
    rows: [
      ...report.data.map((row) => ({
        periodo: row.period,
        ingresos: row.revenue,
        costo: row.cogs,
        ganancia_bruta: row.grossProfit,
        gastos_operacion: row.operatingExpenses,
        intereses_prestamos: row.loanInterest,
        saldos_perdidos: row.lostBalances,
        ganancia_neta: row.netProfit,
      })),
      {
        periodo: 'Total',
        ingresos: summary.totalRevenue,
        costo: summary.costOfGoodsSold,
        ganancia_bruta: summary.grossProfit,
        gastos_operacion: summary.operatingExpenses,
        intereses_prestamos: summary.loanInterest,
        saldos_perdidos: summary.lostBalances,
        ganancia_neta: summary.netProfit,
      },
      ...summary.expensesByCategory.map((category) => ({
        periodo: `Gastos: ${category.categoryName}`,
        ingresos: null,
        costo: null,
        ganancia_bruta: null,
        gastos_operacion: category.amount,
        intereses_prestamos: null,
        saldos_perdidos: null,
        ganancia_neta: null,
      })),
    ],
  });
}

export async function financialProfitability({ tx, actor }: SheetContext, range: ReportRange) {
  const report = await getProfitabilityReport(tx, actor, inRange(range));
  return sheet('financial.profitability', 'financialProfitability', {
    sheetName: 'Rentabilidad por Producto',
    fileSlug: 'rentabilidad',
    formats: { unidades: 'qty', ingresos: 'cop', costo: 'cop', ganancia: 'cop', margen: 'pct' },
    rows: report.byProduct.map((product) => ({
      producto: product.productName,
      unidades: product.units,
      ingresos: product.revenue,
      costo: product.cost,
      ganancia: product.profit,
      margen: product.margin,
    })),
  });
}

export interface ProductFilters {
  categoryId?: string | undefined;
  brandId?: string | undefined;
  productId?: string | undefined;
}

export async function inventoryStockStatus(
  { tx, actor }: SheetContext,
  filters: ProductFilters & { lowStock?: boolean | undefined; outOfStock?: boolean | undefined },
) {
  const report = await getStockStatusReport(tx, actor, filters);
  return sheet('inventory.stock_status', 'inventoryStockStatus', {
    sheetName: 'Estado Inventario',
    fileSlug: 'estado-inventario',
    formats: { stock_actual: 'qty', stock_minimo: 'qty', costo: 'cop', valor_stock: 'cop' },
    rows: report.data.map((item) => ({
      producto: item.productName,
      sku: item.sku,
      unidad: item.unitMeasure || '-',
      stock_actual: item.currentStock,
      stock_minimo: item.minStock,
      costo: item.costPrice,
      valor_stock: item.stockValue,
      estado: STOCK_STATUS_LABELS[item.status] ?? item.status,
      categoria: item.category || 'Sin Categoría',
      marca: item.brand || 'Sin Marca',
    })),
  });
}

export async function inventoryValuation({ tx, actor }: SheetContext, filters: ProductFilters) {
  const report = await getInventoryValuationReport(tx, actor, filters);
  return sheet('inventory.valuation', 'inventoryValuation', {
    sheetName: 'Valoración',
    fileSlug: 'valoracion-inventario',
    formats: { stock_actual: 'qty', costo_promedio: 'cop', valor_total: 'cop' },
    rows: report.data.map((item) => ({
      producto: item.productName,
      sku: item.sku,
      stock_actual: item.currentStock,
      costo_promedio: item.costPrice,
      valor_total: item.totalValue,
      categoria: item.category || 'Sin Categoría',
      marca: item.brand || 'Sin Marca',
    })),
  });
}

export async function inventoryRotation({ tx, actor }: SheetContext, range: ReportRange, filters: ProductFilters) {
  const report = await getInventoryRotationReport(tx, actor, {
    ...filters,
    startDate: range.from,
    endDate: range.to,
  });
  return sheet('inventory.rotation', 'inventoryRotation', {
    sheetName: 'Rotación',
    fileSlug: 'rotacion-inventario',
    formats: { stock_actual: 'qty', total_vendido: 'qty', tasa_rotacion: 'dec', dias_inventario: 'dec' },
    rows: report.data.map((item) => ({
      producto: item.productName,
      sku: item.sku,
      stock_actual: item.currentStock,
      total_vendido: item.totalSold,
      tasa_rotacion: item.rotationRate,
      dias_inventario: item.daysInInventory,
      clasificacion: `${item.classification} - ${ROTATION_LABELS[item.classification] ?? ''}`,
      categoria: item.category || 'Sin Categoría',
      marca: item.brand || 'Sin Marca',
    })),
  });
}

export async function inventoryMovements({ tx, actor }: SheetContext, range: ReportRange, productId?: string) {
  const report = await getStockMovementsReport(tx, actor, { ...inRange(range), productId });
  return sheet('inventory.movements', 'inventoryMovements', {
    sheetName: 'Movimientos',
    fileSlug: 'movimientos-inventario',
    formats: { cantidad: 'qty', stock_anterior: 'qty', stock_nuevo: 'qty' },
    rows: report.data.map((item) => ({
      fecha: movementDate(item.date),
      producto: item.productName,
      tipo: MOVEMENT_LABELS[item.type] ?? item.type,
      cantidad: item.quantity,
      stock_anterior: item.previousStock,
      stock_nuevo: item.newStock,
      razon: item.reason,
      usuario: item.userName,
    })),
  });
}

export async function customersTop({ tx, actor }: SheetContext, range: ReportRange) {
  const customers = await getTopCustomersReport(tx, actor, inRange(range));
  return sheet('customers.top', 'customersTop', {
    sheetName: 'Mejores Clientes',
    fileSlug: 'mejores-clientes',
    formats: { compras: 'int', total: 'cop', ticket_promedio: 'cop', frecuencia: 'perMonth' },
    rows: customers.map((customer) => ({
      cliente: customer.customerName,
      email: customer.email || 'N/A',
      compras: customer.totalPurchases,
      total: customer.totalSpent,
      ticket_promedio: customer.averageTicket,
      frecuencia: customer.frequency,
      ultima_compra: dayMonthYear(toBusinessDay(customer.lastPurchaseDate)),
    })),
  });
}

export async function customersSegments({ tx, actor }: SheetContext, range: ReportRange) {
  const segments = await getCustomerSegmentsReport(tx, actor, inRange(range));
  return sheet('customers.segments', 'customersSegments', {
    sheetName: 'Segmentos de Clientes',
    fileSlug: 'segmentos-clientes',
    formats: { clientes: 'int', ingresos: 'cop', promedio_gastado: 'cop', porcentaje: 'pct' },
    rows: segments.map((segment) => ({
      segmento: segment.segment,
      clientes: segment.customerCount,
      ingresos: segment.totalRevenue,
      promedio_gastado: segment.averageSpent,
      porcentaje: segment.percentage,
    })),
  });
}

export async function customersRetention({ tx, actor }: SheetContext, range: ReportRange) {
  const segments = await getCustomerActivityReport(tx, actor, inRange(range));
  return sheet('customers.retention', 'customersRetention', {
    sheetName: 'Retención de Clientes',
    fileSlug: 'retencion-clientes',
    formats: { clientes: 'int', porcentaje: 'pct', promedio_gastado: 'cop', dias_ultima_compra: 'int' },
    rows: segments.map((segment) => ({
      segmento: segment.segment,
      clientes: segment.customerCount,
      porcentaje: segment.percentage,
      promedio_gastado: segment.averageSpent,
      dias_ultima_compra: segment.daysSinceLastPurchase ?? 'N/A',
    })),
  });
}

const calendarDay = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

const sumOf = (values: number[]): number => values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;

export async function payablesDebts({ tx, actor }: SheetContext, now: Date = new Date()) {
  const { summary, rows } = await getPayableDebtRows(tx, actor, now);
  return sheet('payables.debts', 'accountsPayable', {
    sheetName: 'Cuentas por pagar',
    fileSlug: 'cuentas-por-pagar',
    formats: {
      fecha: 'date',
      total: 'cop',
      pagado: 'cop',
      rebajas: 'cop',
      saldo: 'cop',
      vencido: 'cop',
      proxima_fecha: 'date',
    },
    rows: [
      ...rows.map((row) => ({
        proveedor: row.supplier.name,
        numero: row.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : row.purchaseNumber,
        fecha: calendarDay(row.date),
        total: row.total,
        pagado: row.paid,
        rebajas: row.discounted,
        saldo: row.balance,
        vencido: row.overdue,
        proxima_fecha: row.nextDueDate ? calendarDay(row.nextDueDate) : null,
      })),
      {
        proveedor: 'Total',
        numero: null,
        fecha: null,
        total: sumOf(rows.map((row) => row.total)),
        pagado: sumOf(rows.map((row) => row.paid)),
        rebajas: sumOf(rows.map((row) => row.discounted)),
        saldo: summary.total,
        vencido: summary.overdue,
        proxima_fecha: null,
      },
    ],
  });
}

export async function receivablesDebts({ tx, actor }: SheetContext, storeId?: string, now: Date = new Date()) {
  const { summary, rows } = await getReceivableExportRows(tx, actor, { storeId }, now);
  return sheet('receivables.debts', 'accountsReceivable', {
    sheetName: 'Cuentas por cobrar',
    fileSlug: 'cuentas-por-cobrar',
    formats: { vencimiento: 'date', total: 'cop', abonado: 'cop', saldo: 'cop', vencido: 'cop' },
    rows: [
      ...rows.map((row) => ({
        cliente: receivableName(row.customer) ?? WITHOUT_CUSTOMER,
        tipo: row.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : 'Venta',
        numero: row.number,
        tienda: row.store.name,
        vencimiento: row.dueDate ? calendarDay(row.dueDate) : null,
        total: row.total,
        abonado: row.paid,
        saldo: row.balance,
        vencido: row.overdue,
      })),
      {
        cliente: 'Total',
        tipo: null,
        numero: null,
        tienda: null,
        vencimiento: null,
        total: sumOf(rows.map((row) => row.total)),
        abonado: sumOf(rows.map((row) => row.paid)),
        saldo: summary.total,
        vencido: summary.overdue,
      },
    ],
  });
}

export async function writtenOffDebts({ tx, actor }: SheetContext, storeId?: string) {
  const { summary, rows } = await getWrittenOffReceivables(tx, actor, { storeId });
  return sheet('receivables.written_off', 'writtenOffReceivables', {
    sheetName: 'Saldos perdidos',
    fileSlug: 'saldos-perdidos',
    formats: { fecha: 'date', perdido: 'cop', recuperado: 'cop' },
    rows: [
      ...rows.map((row) => ({
        cliente: receivableName(row.customer) ?? WITHOUT_CUSTOMER,
        tipo: row.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : 'Venta',
        numero: row.number,
        tienda: row.store.name,
        fecha: calendarDay(toBusinessDay(row.markedAt)),
        motivo: row.reason,
        perdido: row.lost,
        recuperado: row.recovered,
      })),
      {
        cliente: 'Total',
        tipo: null,
        numero: null,
        tienda: null,
        fecha: null,
        motivo: null,
        perdido: summary.lost,
        recuperado: summary.recovered,
      },
    ],
  });
}

const LOAN_MOVEMENT_LABELS: Record<LoanMovementKind, string> = { PAYMENT: 'Pago', PREPAYMENT: 'Abono a capital', DISCOUNT: 'Rebaja' };

const loanState = (loan: LoanView): string => {
  if (loan.status === 'PAID') return 'Pagado';
  if (!loan.plan) return 'Sin plan';
  return loan.plan.overdue > 0 ? 'Vencido' : 'Al día';
};

export async function loansList({ tx, actor }: SheetContext, now: Date = new Date()) {
  const { summary, loans, movements } = await getLoanExportData(tx, actor, now);
  const open = (loan: LoanView) => (loan.status === 'OPEN' ? loan.plan : null);
  const paid = movements.filter((movement) => movement.kind !== 'DISCOUNT');
  const discounts = movements.filter((movement) => movement.kind === 'DISCOUNT');
  const total = (label: string, rows: typeof movements) => ({
    prestamista: label,
    fecha_prestamo: null,
    capital_prestamo: null,
    fecha: null,
    tipo: null,
    medio_pago: null,
    monto: sumOf(rows.map((movement) => movement.amount)),
    capital: sumOf(rows.map((movement) => movement.capital)),
    intereses: sumOf(rows.map((movement) => movement.interest)),
    notas: null,
  });
  const movementSheet = sheet('loans.list', 'loanMovements', {
    sheetName: 'Movimientos',
    fileSlug: 'prestamos',
    formats: { fecha_prestamo: 'date', capital_prestamo: 'cop', fecha: 'date', monto: 'cop', capital: 'cop', intereses: 'cop' },
    rows: [
      ...movements.map((movement) => ({
        prestamista: movement.lender,
        fecha_prestamo: calendarDay(movement.loanDate),
        capital_prestamo: movement.principal,
        fecha: calendarDay(movement.date),
        tipo: LOAN_MOVEMENT_LABELS[movement.kind],
        medio_pago: movement.paymentMethod,
        monto: movement.amount,
        capital: movement.capital,
        intereses: movement.interest,
        notas: movement.notes,
      })),
      total('Total pagado', paid),
      total('Total rebajas', discounts),
    ],
  });
  return {
    ...sheet('loans.list', 'loans', {
      sheetName: 'Préstamos',
      fileSlug: 'prestamos',
      formats: {
        fecha: 'date',
        capital: 'cop',
        capital_pendiente: 'cop',
        falta_con_intereses: 'cop',
        vencido: 'cop',
        proxima_fecha: 'date',
        proxima_valor: 'cop',
      },
      rows: [
        ...loans.map((loan) => ({
          prestamista: loan.lender,
          fecha: calendarDay(loan.loanDate),
          capital: loan.principal,
          capital_pendiente: loan.outstanding,
          falta_con_intereses: open(loan)?.remaining ?? null,
          vencido: open(loan)?.overdue ?? null,
          proxima_fecha: open(loan)?.nextDue ? calendarDay(open(loan)!.nextDue!.dueDate) : null,
          proxima_valor: open(loan)?.nextDue?.pending ?? null,
          estado: loanState(loan),
        })),
        {
          prestamista: 'Total',
          fecha: null,
          capital: sumOf(loans.map((loan) => loan.principal)),
          capital_pendiente: summary.outstanding,
          falta_con_intereses: sumOf(loans.map((loan) => open(loan)?.remaining ?? 0)),
          vencido: summary.overdue.amount,
          proxima_fecha: null,
          proxima_valor: null,
          estado: null,
        },
      ],
    }),
    more: [movementSheet],
  };
}
