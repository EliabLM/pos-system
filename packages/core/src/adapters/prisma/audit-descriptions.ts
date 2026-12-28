import { EXCEL_REPORTS, isExcelReport } from '../../domain/report-export.js';
import type { AuditEvent } from './audit.js';
import { fieldLabel, formatAuditValue, HIDDEN_LABEL, loginFailure } from './audit-values.js';

export const EVENT_LABELS: Record<AuditEvent, string> = {
  'auth.login': 'Inicio de sesión',
  'auth.logout': 'Cierre de sesión',
  'auth.login_failed': 'Intento fallido de entrar',
  'report.exported': 'Reporte exportado a Excel',
  'invitation.created': 'Invitación creada',
  'invitation.cancelled': 'Invitación revocada',
  'invitation.accepted': 'Invitación aceptada',
  'user.role_changed': 'Cambio de rol',
  'user.password_changed': 'Cambio de contraseña',
  'user.removed': 'Usuario dado de baja',
  'user.restored': 'Usuario restaurado',
  'user.email_verified': 'Correo confirmado',
  'sale.created': 'Venta registrada',
  'sale.updated': 'Venta modificada',
  'sale.cancelled': 'Venta anulada',
  'sale.written_off': 'Saldo de una venta dado por perdido',
  'sale.write_off_undone': 'Saldo perdido de una venta deshecho',
  'customer_opening_balance.written_off': 'Saldo inicial de cliente dado por perdido',
  'customer_opening_balance.write_off_undone': 'Saldo inicial de cliente perdido deshecho',
  'sale.discount_applied': 'Descuento en venta',
  'sale.price_raised': 'Precio por encima del de lista',
  'sale.approval_requested': 'Venta enviada para aprobación',
  'sale.approval_withdrawn': 'Venta pendiente retirada',
  'sale.approval_cancelled': 'Venta pendiente cancelada por cierre de turno',
  'sale.approval_approved': 'Venta sin stock aprobada',
  'sale.approval_rejected': 'Venta pendiente rechazada',
  'customer_collection.opened': 'Cobro por WhatsApp abierto',
  'sale_payment.created': 'Abono registrado',
  'sale_payment.updated': 'Abono corregido',
  'sale_payment.deleted': 'Abono borrado',
  'shift.opened': 'Turno abierto',
  'shift.counted': 'Efectivo contado',
  'shift.closed': 'Turno cerrado',
  'cash_movement.created': 'Movimiento de caja',
  'stock.adjusted': 'Ajuste de stock',
  'purchase.received': 'Compra recibida',
  'purchase.cancelled': 'Compra cancelada',
  'product.price_changed': 'Cambio de precio',
  'product.created': 'Producto creado',
  'product.updated': 'Producto modificado',
  'product.deleted': 'Producto borrado',
  'category.created': 'Categoría creada',
  'category.updated': 'Categoría modificada',
  'category.deleted': 'Categoría borrada',
  'brand.created': 'Marca creada',
  'brand.updated': 'Marca modificada',
  'brand.deleted': 'Marca borrada',
  'unit_measure.created': 'Unidad de medida creada',
  'unit_measure.updated': 'Unidad de medida modificada',
  'unit_measure.deleted': 'Unidad de medida borrada',
  'payment_method.created': 'Medio de pago creado',
  'payment_method.updated': 'Medio de pago modificado',
  'payment_method.deleted': 'Medio de pago borrado',
  'seller.created': 'Vendedor creado',
  'seller.updated': 'Vendedor modificado',
  'seller.deleted': 'Vendedor borrado',
  'customer.created': 'Cliente creado',
  'customer.updated': 'Cliente modificado',
  'customer.deleted': 'Cliente borrado',
  'supplier.created': 'Proveedor creado',
  'supplier.updated': 'Proveedor modificado',
  'supplier.deleted': 'Proveedor borrado',
  'purchase.created': 'Compra creada',
  'supplier_payment.created': 'Pago a proveedor registrado',
  'supplier_payment.updated': 'Pago a proveedor modificado',
  'supplier_payment.deleted': 'Pago a proveedor borrado',
  'supplier_payment.receipt_added': 'Soporte de pago agregado',
  'supplier_payment.receipt_removed': 'Soporte de pago quitado',
  'supplier_discount.created': 'Rebaja del proveedor registrada',
  'supplier_discount.updated': 'Rebaja del proveedor modificada',
  'supplier_discount.deleted': 'Rebaja del proveedor borrada',
  'payment_plan.created': 'Plan de pagos definido',
  'payment_plan.updated': 'Plan de pagos cambiado',
  'payment_plan.removed': 'Plan de pagos quitado',
  'customer_opening_balance.created': 'Saldo inicial de cliente anotado',
  'customer_opening_balance.updated': 'Saldo inicial de cliente modificado',
  'customer_opening_balance.deleted': 'Saldo inicial de cliente borrado',
  'opening_balance.created': 'Saldo inicial anotado',
  'opening_balance.updated': 'Saldo inicial modificado',
  'opening_balance.deleted': 'Saldo inicial borrado',
  'purchase.still_owed': 'Compra marcada con Todavía la debo',
  'purchase.still_owed_undone': 'Compra desmarcada: ya no la debe',
  'stock_movement.created': 'Movimiento de stock',
  'stock_movement.deleted': 'Movimiento de stock borrado',
  'store.created': 'Tienda creada',
  'store.updated': 'Tienda modificada',
  'store.deleted': 'Tienda borrada',
  'cash_register.created': 'Caja creada',
  'cash_register.updated': 'Caja modificada',
  'business_setting.created': 'Configuración creada',
  'business_setting.updated': 'Configuración modificada',
  'organization.created': 'Negocio creado',
  'user.updated': 'Usuario modificado',
  'notice_preference.updated': 'Aviso por correo modificado',
  'assistant_connection.deleted': 'Asistente desconectado',
  'expense.created': 'Gasto registrado',
  'expense.updated': 'Gasto modificado',
  'expense.deleted': 'Gasto borrado',
  'expense_category.created': 'Categoría de gasto creada',
  'expense_category.updated': 'Categoría de gasto modificada',
  'expense_category.deleted': 'Categoría de gasto borrada',
  'loan.created': 'Préstamo registrado',
  'loan.updated': 'Préstamo modificado',
  'loan.deleted': 'Préstamo borrado',
  'loan.receipt_added': 'Soporte de préstamo agregado',
  'loan.receipt_removed': 'Soporte de préstamo quitado',
  'loan_plan.created': 'Plan de cuotas definido',
  'loan_plan.updated': 'Plan de cuotas corregido',
  'loan_plan.removed': 'Plan de cuotas quitado',
  'loan_payment.created': 'Pago de préstamo registrado',
  'loan_payment.updated': 'Pago de préstamo modificado',
  'loan_payment.deleted': 'Pago de préstamo borrado',
  'loan_payment.receipt_added': 'Soporte de pago de préstamo agregado',
  'loan_payment.receipt_removed': 'Soporte de pago de préstamo quitado',
  'loan_plan.replaced': 'Plan de cuotas reemplazado',
  'loan_plan.restored': 'Plan de cuotas anterior devuelto',
  'loan_prepayment.created': 'Abono a capital registrado',
  'loan_prepayment.updated': 'Abono a capital modificado',
  'loan_prepayment.deleted': 'Abono a capital borrado',
  'loan_discount.created': 'Rebaja del prestamista registrada',
  'loan_discount.deleted': 'Rebaja del prestamista borrada',
  'assistant.sale_created': 'Venta por el asistente',
  'assistant.payment_added': 'Abono por el asistente',
  'assistant.shift_opened': 'Turno abierto por el asistente',
  'assistant.cash_movement_recorded': 'Ingreso o retiro por el asistente',
};

const ROLE_LABELS: Record<string, string> = { OWNER: 'Propietario', ADMIN: 'Administrador' };

const money = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

type Values = Record<string, unknown>;

const asValues = (value: unknown): Values =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Values) : {};

const amount = (value: unknown) => (typeof value === 'number' ? money.format(value) : '—');
const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '—');
const storeName = (value: unknown) => (typeof value === 'string' ? value : 'Todo el negocio');
const noteText = (value: unknown) => (typeof value === 'string' ? `«${value}»` : 'sin nota');
const role = (value: unknown) => ROLE_LABELS[text(value)] ?? text(value);
const statusText = (value: unknown) => STATUS_LABELS[text(value)] ?? text(value);

export interface AuditFacts {
  event: AuditEvent | null;
  targetName: string | null;
  oldValues: unknown;
  newValues: unknown;
  productNames?: ReadonlyMap<string, string>;
  names?: ReadonlyMap<string, string>;
  sales?: ReadonlyMap<string, { saleNumber: string; total: number }>;
  targetId?: string | null;
  registerName?: string | null;
  purchase?: AuditPurchase | null;
}

export interface AuditPurchase {
  purchaseNumber: string;
  kind: string;
  date: string;
}

const purchaseLabel = (purchase: AuditPurchase | null | undefined, values: Values): string =>
  purchase?.kind === 'OPENING_BALANCE' ? `Saldo inicial ${purchase.date}` : purchase?.purchaseNumber ?? text(values.purchaseNumber);

const withPurchase = (purchase: AuditPurchase | null | undefined, changes: string[]): string =>
  [...(purchase ? [purchaseLabel(purchase, {})] : []), ...(changes.length > 0 ? [changes.join(', ')] : [])].join(' · ');

export const UNKNOWN_EVENT_LABEL = 'Hizo un cambio';

const idOf = (value: unknown) => (typeof value === 'string' ? value : null);

export const referencedIds = (values: unknown, key: 'saleId' | 'cashRegisterId' | 'purchaseId'): string[] => {
  const id = idOf(asValues(values)[key]);
  return id ? [id] : [];
};

const MOVEMENT_LABELS: Record<string, string> = { DEPOSIT: 'Ingreso', WITHDRAWAL: 'Retiro', REFUND: 'Devolución' };
const STATUS_LABELS: Record<string, string> = {
  PAID: 'pagada',
  PENDING: 'pendiente',
  OVERDUE: 'vencida',
  CANCELLED: 'anulada',
};
const day = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : 'sin fecha');

export const REFERENCED_KEYS = [
  'productId',
  'categoryId',
  'paymentMethodId',
  'storeId',
  'supplierId',
  'brandId',
  'unitMeasureId',
  'customerId',
  'sellerId',
] as const;

export const referencedNameIds = (values: unknown): string[] => {
  const all = { ...asValues(asValues(values).filters), ...asValues(values) };
  return REFERENCED_KEYS.flatMap((key) => {
    const id = idOf(all[key]);
    return id ? [id] : [];
  });
};

const changesText = (before: Values, after: Values, names: ReadonlyMap<string, string>): string =>
  Object.keys(after)
    .map((key) => {
      if (key === 'isActive') return after.isActive === true ? 'activado' : 'desactivado';
      const label = fieldLabel(key).toLowerCase();
      if (formatAuditValue(key, after[key], names) === HIDDEN_LABEL) return `${label} cambiado`;
      return `${label} ${formatAuditValue(key, before[key], names)} → ${formatAuditValue(key, after[key], names)}`;
    })
    .join(', ');

const ENTITY_EVENT = /^(product|category|brand|unit_measure|payment_method|seller|customer|supplier|store|cash_register)\.(created|updated|deleted)$/;

const nameIn = (names: ReadonlyMap<string, string> | undefined, value: unknown, fallback: unknown) =>
  (typeof value === 'string' && names?.get(value)) || (typeof fallback === 'string' ? fallback : null);

const PLAN_FREQUENCIES: Record<string, string> = { ONCE: 'Una sola vez', WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' };

const planText = (values: Values): string =>
  values.frequency === 'ONCE'
    ? `Una sola vez el ${text(values.firstDate)}`
    : `${PLAN_FREQUENCIES[text(values.frequency)] ?? '—'} de ${amount(values.installmentAmount)} desde el ${text(values.firstDate)}`;

const LOAN_FREQUENCIES: Record<string, string> = { DAILY: 'diarias', WEEKLY: 'semanales', BIWEEKLY: 'quincenales', MONTHLY: 'mensuales' };

const loanPlanText = (values: Values): string =>
  values.kind === 'INTEREST_ONLY'
    ? [
        `Solo intereses ${LOAN_FREQUENCIES[text(values.frequency)] ?? '—'} de ${amount(values.installmentAmount)} desde el ${text(values.firstDate)}`,
        `capital el ${text(values.finalDate)}`,
        `devuelve ${amount(values.total)}`,
        ...(typeof values.monthlyRate === 'number' ? [`tasa ${values.monthlyRate} % mensual`] : []),
      ].join(' · ')
    : [
        `${text(values.installments)} cuotas ${LOAN_FREQUENCIES[text(values.frequency)] ?? '—'} de ${amount(values.installmentAmount)} desde el ${text(values.firstDate)}`,
        `devuelve ${amount(values.total)}`,
        ...(typeof values.monthlyRate === 'number' ? [`tasa ${values.monthlyRate} % mensual`] : []),
      ].join(' · ');

const loanPlanOrNone = (values: Values): string => (typeof values.kind === 'string' ? loanPlanText(values) : 'sin plan');

const STOCK_TYPES: Record<string, string> = { IN: 'Entrada', OUT: 'Salida', ADJUSTMENT: 'Ajuste' };

export const costChangeProductIds = (newValues: unknown): string[] => {
  const changes = asValues(newValues).costChanges;
  return Array.isArray(changes)
    ? changes.flatMap((change) => {
        const { productId } = asValues(change);
        return typeof productId === 'string' ? [productId] : [];
      })
    : [];
};

const costChangesText = (after: Values, names: ReadonlyMap<string, string> | undefined): string[] => {
  const changes = Array.isArray(after.costChanges) ? after.costChanges.map(asValues) : [];
  if (changes.length === 0) return [];
  const lines = changes.map(
    (change) =>
      `${(typeof change.productId === 'string' && names?.get(change.productId)) || '—'}: ${amount(change.previousCost)} → ${amount(change.newCost)}`,
  );
  return [`costo promedio de ${lines.join(', ')}`];
};

const saleOf = (entry: AuditFacts, id: string | null | undefined) => (id ? entry.sales?.get(id) : undefined);

export const describeAuditEntry = (entry: AuditFacts): string => {
  const before = asValues(entry.oldValues);
  const after = asValues(entry.newValues);
  const target = entry.targetName ?? '—';
  const names = entry.names ?? entry.productNames;
  const named = (values: Values, idKey: string, nameKey: string) => nameIn(names, values[idKey], values[nameKey]);

  const entity = entry.event ? ENTITY_EVENT.exec(entry.event) : null;
  if (entity) {
    const values = entity[2] === 'deleted' ? before : after;
    const label = entry.targetName ?? (typeof values.name === 'string' ? formatAuditValue('name', values.name, new Map()) : '—');
    return entity[2] === 'updated' ? `${label}: ${changesText(before, after, names ?? new Map())}` : label;
  }

  switch (entry.event) {
    case 'invitation.created':
    case 'invitation.accepted':
    case 'invitation.cancelled': {
      const values = entry.event === 'invitation.cancelled' ? before : after;
      if (typeof values.email === 'string') return values.email;
      return `${role(values.role)} · ${storeName(named(values, 'storeId', 'store'))}`;
    }
    case 'auth.login_failed':
      return loginFailure(text(after.reason)) ?? 'Intento fallido';
    case 'report.exported': {
      const filters = asValues(after.filters);
      const report = text(after.report);
      return [
        isExcelReport(report) ? EXCEL_REPORTS[report].label : report,
        ...(typeof filters.from === 'string' ? [`${filters.from} a ${text(filters.to)}`] : []),
        storeName(nameIn(names, filters.storeId, null)),
      ].join(' · ');
    }
    case 'user.role_changed':
      return `${target}: ${role(before.role)} → ${role(after.role)}`;
    case 'user.removed':
    case 'user.restored':
      return `${target} · ${role(after.role ?? before.role)}`;
    case 'notice_preference.updated':
      return `Aviso de las cuentas por pagar: ${after.dueNoticeEnabled === true ? 'encendido' : 'apagado'}`;
    case 'user.updated':
      return `${target}: ${changesText(before, after, names ?? new Map())}`;
    case 'assistant_connection.deleted':
      return typeof before.clientId === 'string' && URL.canParse(before.clientId)
        ? new URL(before.clientId).host
        : text(before.clientId);
    case 'purchase.created':
      return `${text(after.purchaseNumber)} por ${amount(after.total)}`;
    case 'supplier_payment.created':
    case 'supplier_payment.deleted': {
      const values = entry.event === 'supplier_payment.deleted' ? before : after;
      return [
        `${purchaseLabel(entry.purchase, values)} por ${amount(values.amount)}${typeof values.allocationId === 'string' ? ' (repartido)' : ''}`,
        text(values.paymentDate),
        text(named(values, 'paymentMethodId', 'paymentMethod')),
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'supplier_payment.receipt_added':
    case 'supplier_payment.receipt_removed': {
      const values = entry.event === 'supplier_payment.receipt_removed' ? before : after;
      return `${purchaseLabel(entry.purchase, values)} · pago por ${amount(values.amount)} del ${text(values.paymentDate)}`;
    }
    case 'supplier_payment.updated':
      return withPurchase(entry.purchase, [
        ...('paymentDate' in after ? [`fecha ${text(before.paymentDate)} → ${text(after.paymentDate)}`] : []),
        ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
        ...('paymentMethodId' in after
          ? [`medio ${text(named(before, 'paymentMethodId', 'paymentMethod'))} → ${text(named(after, 'paymentMethodId', 'paymentMethod'))}`]
          : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ]);
    case 'supplier_discount.created':
    case 'supplier_discount.deleted': {
      const values = entry.event === 'supplier_discount.deleted' ? before : after;
      return [`${purchaseLabel(entry.purchase, values)} por ${amount(values.amount)}`, text(values.reason)].join(' · ');
    }
    case 'supplier_discount.updated':
      return withPurchase(entry.purchase, [
        ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
        ...('reason' in after ? [`motivo ${text(before.reason)} → ${text(after.reason)}`] : []),
      ]);
    case 'payment_plan.created':
    case 'payment_plan.updated':
      return `${purchaseLabel(entry.purchase, after)} · ${planText(after)}`;
    case 'payment_plan.removed':
      return purchaseLabel(entry.purchase, before);
    case 'opening_balance.created':
    case 'opening_balance.deleted': {
      const values = entry.event === 'opening_balance.deleted' ? before : after;
      return [
        `${text(named(values, 'supplierId', 'supplier'))} por ${amount(values.amount)}`,
        text(values.date),
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'opening_balance.updated':
      return [
        ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
        ...('date' in after ? [`fecha ${text(before.date)} → ${text(after.date)}`] : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ].join(', ');
    case 'customer_opening_balance.created':
    case 'customer_opening_balance.deleted': {
      const values = entry.event === 'customer_opening_balance.deleted' ? before : after;
      return [
        `${text(named(values, 'customerId', 'customer'))} por ${amount(values.amount)}`,
        storeName(named(values, 'storeId', 'store')),
        `vence ${text(values.dueDate)}`,
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'customer_opening_balance.updated':
      return [
        `${text(named(before, 'customerId', 'customer'))}:`,
        [
          ...('customerId' in after
            ? [`cliente ${text(named(before, 'customerId', 'customer'))} → ${text(named(after, 'customerId', 'customer'))}`]
            : []),
          ...('storeId' in after ? [`tienda ${storeName(named(before, 'storeId', 'store'))} → ${storeName(named(after, 'storeId', 'store'))}`] : []),
          ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
          ...('dueDate' in after ? [`vence ${text(before.dueDate)} → ${text(after.dueDate)}`] : []),
          ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
        ].join(', '),
      ].join(' ');
    case 'purchase.still_owed':
      return `${text(after.purchaseNumber)} por ${amount(after.total)}`;
    case 'purchase.still_owed_undone':
      return text(before.purchaseNumber);
    case 'stock_movement.created':
      return [
        `${named(after, 'productId', 'product') ?? '—'}: ${STOCK_TYPES[text(after.type)] ?? 'Movimiento'} de ${text(after.quantity)}`,
        `stock ${text(after.previousStock)} → ${text(after.newStock)}`,
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    case 'stock_movement.deleted':
      return [
        `${named(before, 'productId', 'product') ?? '—'}: ${STOCK_TYPES[text(before.type)] ?? 'Movimiento'} de ${text(before.quantity)} borrada`,
        `stock ${text(before.currentStock)} → ${text(after.currentStock)}`,
      ].join(' · ');
    case 'business_setting.created':
      return `${target}: ${text(after.value)}`;
    case 'business_setting.updated':
      return `${target}: ${text(before.value)} → ${text(after.value)}`;
    case 'organization.created':
    case 'user.email_verified':
      return target;
    case 'user.password_changed':
      return [
        `${target} · sesiones cerradas: ${text(after.closedSessions)}`,
        ...(typeof after.disconnectedAssistants === 'number'
          ? [`asistentes desconectados: ${after.disconnectedAssistants}`]
          : []),
      ].join(' · ');
    case 'purchase.received':
      return [
        `${text(after.purchaseNumber)} por ${amount(after.total)}`,
        ...costChangesText(after, entry.productNames),
      ].join(' · ');
    case 'purchase.cancelled':
      return [
        `${text(after.purchaseNumber)} por ${amount(after.total)}`,
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    case 'sale.written_off':
      return [`${text(saleOf(entry, entry.targetId)?.saleNumber ?? target)} por ${amount(after.amount)}`, text(after.reason)].join(' · ');
    case 'sale.write_off_undone':
      return [`${text(saleOf(entry, entry.targetId)?.saleNumber ?? target)}: vuelve a deber ${amount(after.amount)}`, text(before.reason)].join(' · ');
    case 'customer_opening_balance.written_off':
      return [`${text(named(after, 'customerId', 'customer'))} por ${amount(after.amount)}`, text(after.reason)].join(' · ');
    case 'customer_opening_balance.write_off_undone':
      return [`${text(named(after, 'customerId', 'customer'))}: vuelve a deber ${amount(after.amount)}`, text(before.reason)].join(' · ');
    case 'sale.cancelled': {
      const sale = saleOf(entry, entry.targetId);
      return [
        `${text(after.saleNumber ?? sale?.saleNumber)} por ${amount(after.total ?? sale?.total)}`,
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    }
    case 'sale.discount_applied':
    case 'sale.price_raised': {
      const items = Array.isArray(after.items) ? after.items.map(asValues) : [];
      const listed = Array.isArray(before.items) ? before.items.map(asValues) : [];
      const lines = items.map(
        (item, index) =>
          `${text(item.quantity)} × ${amount(item.listPrice ?? listed[index]?.unitPrice)} → ${amount(item.unitPrice)}`,
      );
      return `${text(after.saleNumber ?? saleOf(entry, entry.targetId)?.saleNumber)}: ${lines.join(', ')}`;
    }
    case 'sale.created':
      return `${text(after.saleNumber)} por ${amount(after.total)}`;
    case 'sale.updated':
      return [
        text(saleOf(entry, entry.targetId)?.saleNumber),
        ...('status' in after ? [`estado ${statusText(before.status)} → ${statusText(after.status)}`] : []),
        ...('dueDate' in after ? [`vence ${day(before.dueDate)} → ${day(after.dueDate)}`] : []),
        ...('customerId' in after ? ['cliente cambiado'] : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ].join(' · ');
    case 'customer_collection.opened':
      return text(after.openedOn);
    case 'sale_payment.created':
    case 'sale_payment.deleted': {
      const values = entry.event === 'sale_payment.deleted' ? before : after;
      if (idOf(values.customerOpeningBalanceId)) return `Saldo inicial: ${amount(values.amount)}`;
      return `${text(saleOf(entry, idOf(values.saleId))?.saleNumber)}: ${amount(values.amount)}`;
    }
    case 'sale_payment.updated':
      return 'amount' in after ? `${amount(before.amount)} → ${amount(after.amount)}` : 'Referencia, nota o fecha';
    case 'shift.opened':
      return `${entry.registerName ?? '—'} · base ${amount(after.base)}`;
    case 'shift.counted':
      return `contado ${amount(after.countedCash)} · esperado ${amount(after.expectedCash)} · diferencia ${amount(after.difference)}`;
    case 'shift.closed':
      return [after.forced === true ? 'Cierre forzado' : 'Cierre', noteText(after.closingNote)].join(' · ');
    case 'cash_movement.created':
      return [
        `${MOVEMENT_LABELS[text(after.type)] ?? 'Movimiento'} de ${amount(after.amount)}`,
        ...(entry.registerName ? [entry.registerName] : []),
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    case 'sale.approval_requested': {
      const missing = Array.isArray(after.shortages) ? after.shortages.length : 0;
      return `${amount(after.total)} · ${missing} ${missing === 1 ? 'producto' : 'productos'} sin stock suficiente`;
    }
    case 'sale.approval_withdrawn':
    case 'sale.approval_cancelled':
      return text(after.reason);
    case 'sale.approval_approved': {
      const entries = Array.isArray(after.entries) ? after.entries.map(asValues) : [];
      const units = entries.reduce((sum, entry) => sum + (typeof entry.quantity === 'number' ? entry.quantity : 0), 0);
      return `${text(after.saleNumber)} por ${amount(after.total)} · entrada automática: ${units} ${units === 1 ? 'unidad' : 'unidades'}`;
    }
    case 'sale.approval_rejected':
      return 'Rechazada por el propietario';
    case 'stock.adjusted':
      return [
        `${target}: ${text(before.stock)} → ${text(after.stock)}`,
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    case 'product.price_changed': {
      const changes = [
        ...(before.salePrice !== after.salePrice
          ? [`venta ${amount(before.salePrice)} → ${amount(after.salePrice)}`]
          : []),
        ...(before.costPrice !== after.costPrice
          ? [`costo ${amount(before.costPrice)} → ${amount(after.costPrice)}`]
          : []),
      ];
      return `${target}: ${changes.join(', ')}`;
    }
    case 'expense.updated': {
      const changes = [
        ...('expenseDate' in after
          ? [`fecha ${text(before.expenseDate)} → ${text(after.expenseDate)}`]
          : []),
        ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
        ...('category' in after || 'categoryId' in after
          ? [`categoría ${text(named(before, 'categoryId', 'category'))} → ${text(named(after, 'categoryId', 'category'))}`]
          : []),
        ...('paymentMethod' in after || 'paymentMethodId' in after
          ? [
              `medio ${text(named(before, 'paymentMethodId', 'paymentMethod'))} → ${text(named(after, 'paymentMethodId', 'paymentMethod'))}`,
            ]
          : []),
        ...('store' in after || 'storeId' in after
          ? [`tienda ${storeName(named(before, 'storeId', 'store'))} → ${storeName(named(after, 'storeId', 'store'))}`]
          : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ];
      return changes.join(', ');
    }
    case 'expense.created':
    case 'expense.deleted': {
      const values = entry.event === 'expense.deleted' ? before : after;
      return [
        `${text(named(values, 'categoryId', 'category'))} por ${amount(values.amount)} · ${text(values.expenseDate)}`,
        text(named(values, 'paymentMethodId', 'paymentMethod')),
        storeName(named(values, 'storeId', 'store')),
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'loan.created':
    case 'loan.deleted': {
      const values = entry.event === 'loan.deleted' ? before : after;
      return [
        `${text(values.lender)} · ${amount(values.principal)} · ${text(values.loanDate)}`,
        typeof values.disbursedOn === 'string'
          ? `entró ${amount(values.disbursedAmount)} por ${text(named(values, 'paymentMethodId', 'paymentMethod'))} el ${values.disbursedOn}`
          : 'sin entrada de dinero',
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'loan.receipt_added':
    case 'loan.receipt_removed': {
      const values = entry.event === 'loan.receipt_removed' ? before : after;
      return `${text(values.lender)} · ${amount(values.principal)} · ${text(values.loanDate)}`;
    }
    case 'loan_payment.receipt_added':
    case 'loan_payment.receipt_removed': {
      const values = entry.event === 'loan_payment.receipt_removed' ? before : after;
      return `${text(values.lender)} · pago por ${amount(values.amount)} del ${text(values.paymentDate)}`;
    }
    case 'loan.updated': {
      const changes = [
        ...('lender' in after ? [`prestamista ${text(before.lender)} → ${text(after.lender)}`] : []),
        ...('principal' in after ? [`capital ${amount(before.principal)} → ${amount(after.principal)}`] : []),
        ...('loanDate' in after ? [`fecha ${text(before.loanDate)} → ${text(after.loanDate)}`] : []),
        ...('disbursedOn' in after ? [`fecha de la entrada ${text(before.disbursedOn)} → ${text(after.disbursedOn)}`] : []),
        ...('paymentMethodId' in after
          ? [`medio ${text(named(before, 'paymentMethodId', 'paymentMethod'))} → ${text(named(after, 'paymentMethodId', 'paymentMethod'))}`]
          : []),
        ...('disbursedAmount' in after
          ? [`plata entregada ${amount(before.disbursedAmount)} → ${amount(after.disbursedAmount)}`]
          : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ];
      return changes.join(', ');
    }
    case 'loan_plan.created':
      return `${text(after.lender)} · ${loanPlanText(after)}`;
    case 'loan_plan.updated':
      return `${text(after.lender)} · ${loanPlanText(before)} → ${loanPlanText(after)}`;
    case 'loan_plan.removed':
      return `${text(before.lender)} · ${loanPlanText(before)}`;
    case 'loan_plan.replaced':
    case 'loan_plan.restored':
      return `${text(after.lender)} · ${loanPlanOrNone(before)} → ${loanPlanOrNone(after)}`;
    case 'loan_prepayment.created':
    case 'loan_prepayment.deleted': {
      const values = entry.event === 'loan_prepayment.deleted' ? before : after;
      return [
        `${text(values.lender)} · abono a capital de ${amount(values.amount)}`,
        text(values.paymentDate),
        text(named(values, 'paymentMethodId', 'paymentMethod')),
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'loan_discount.created':
    case 'loan_discount.deleted': {
      const values = entry.event === 'loan_discount.deleted' ? before : after;
      return [`${text(values.lender)} · rebaja de ${amount(values.amount)}`, text(values.discountDate), text(values.reason)].join(' · ');
    }
    case 'loan_payment.created':
    case 'loan_payment.deleted': {
      const values = entry.event === 'loan_payment.deleted' ? before : after;
      return [
        `${text(values.lender)} · ${amount(values.amount)}: ${amount(values.capital)} de capital y ${amount(values.interest)} de intereses`,
        text(values.paymentDate),
        text(named(values, 'paymentMethodId', 'paymentMethod')),
        ...(typeof values.notes === 'string' ? [values.notes] : []),
      ].join(' · ');
    }
    case 'loan_payment.updated':
    case 'loan_prepayment.updated': {
      const changes = [
        ...('paymentDate' in after ? [`fecha ${text(before.paymentDate)} → ${text(after.paymentDate)}`] : []),
        ...('amount' in after ? [`monto ${amount(before.amount)} → ${amount(after.amount)}`] : []),
        ...('interest' in after ? [`intereses ${amount(before.interest)} → ${amount(after.interest)}`] : []),
        ...('paymentMethodId' in after
          ? [`medio ${text(named(before, 'paymentMethodId', 'paymentMethod'))} → ${text(named(after, 'paymentMethodId', 'paymentMethod'))}`]
          : []),
        ...('notes' in after ? [`nota ${noteText(before.notes)} → ${noteText(after.notes)}`] : []),
      ].join(', ');
      return entry.targetName ? `${entry.targetName} · ${changes}` : changes;
    }
    case 'expense_category.created':
      return text(after.name);
    case 'expense_category.deleted':
      return text(before.name);
    case 'expense_category.updated':
      return [
        ...('name' in after ? [`nombre ${text(before.name)} → ${text(after.name)}`] : []),
        ...('isActive' in after ? [after.isActive === true ? 'activada' : 'desactivada'] : []),
      ].join(', ');
    case 'assistant.sale_created':
      return `${text(after.saleNumber)} por ${amount(after.total)}`;
    case 'assistant.payment_added':
      return `${text(after.saleNumber)}: ${amount(after.amount)} · saldo por cobrar ${amount(after.balance)}`;
    case 'assistant.shift_opened':
      return `${text(after.cashRegister)} · base ${amount(after.base)}`;
    case 'assistant.cash_movement_recorded':
      return [
        `${after.type === 'DEPOSIT' ? 'Ingreso' : 'Retiro'} de ${amount(after.amount)}`,
        ...(typeof after.reason === 'string' ? [after.reason] : []),
      ].join(' · ');
    default:
      return '';
  }
};
