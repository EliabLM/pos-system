import { BUSINESS_TIME_ZONE } from '../../domain/business-day.js';
import { EXCEL_REPORTS, isExcelReport } from '../../domain/report-export.js';
import type { AuditTheme } from './audit.js';

export const THEME_LABELS: Record<AuditTheme, string> = {
  SALES: 'Ventas',
  CASH: 'Caja',
  INVENTORY: 'Inventario',
  PURCHASES: 'Compras',
  EXPENSES: 'Gastos',
  CATALOG: 'Catálogo',
  USERS: 'Usuarios',
  BUSINESS: 'Negocio',
};

export const HIDDEN_LABEL = 'Dato personal';
export const MISSING_LABEL = 'Ya no existe';
const HIDDEN = '***';
const EMPTY = '—';

export const FIELD_LABELS: Record<string, string> = {
  name: 'Nombre',
  firstName: 'Nombre',
  lastName: 'Apellido',
  description: 'Descripción',
  image: 'Imagen',
  imageKey: 'Imagen',
  barcode: 'Código de barras',
  sku: 'SKU',
  categoryId: 'Categoría',
  brandId: 'Marca',
  unitMeasureId: 'Unidad',
  paymentMethodId: 'Medio de pago',
  supplierId: 'Proveedor',
  customerId: 'Cliente',
  sellerId: 'Vendedor',
  productId: 'Producto',
  saleId: 'Venta',
  customerOpeningBalanceId: 'Saldo inicial',
  purchaseId: 'Compra',
  loanId: 'Préstamo',
  cashRegisterId: 'Caja',
  shiftId: 'Turno',
  storeId: 'Tienda',
  userId: 'Persona',
  invitedBy: 'Invitó',
  minStock: 'Stock mínimo',
  currentStock: 'Stock',
  previousStock: 'Stock anterior',
  newStock: 'Stock nuevo',
  stock: 'Stock',
  quantity: 'Cantidad',
  alcoholGrade: 'Grado de alcohol',
  volume: 'Volumen',
  size: 'Talla',
  color: 'Color',
  model: 'Modelo',
  abbreviation: 'Abreviación',
  type: 'Tipo',
  email: 'Correo',
  phone: 'Teléfono',
  address: 'Dirección',
  city: 'Ciudad',
  department: 'Departamento',
  document: 'Documento',
  documentType: 'Tipo de documento',
  contactName: 'Contacto',
  taxId: 'NIT',
  nit: 'NIT',
  businessType: 'Giro',
  saleNumberPrefix: 'Prefijo de ventas',
  saleNumber: 'Número de venta',
  purchaseNumber: 'Número de compra',
  value: 'Valor',
  key: 'Clave',
  role: 'Rol',
  status: 'Estado',
  isActive: 'Activo',
  isDefault: 'Principal',
  forced: 'Cierre forzado',
  salePrice: 'Precio de venta',
  costPrice: 'Costo',
  unitPrice: 'Precio unitario',
  unitCost: 'Costo unitario',
  listPrice: 'Precio de lista',
  subtotal: 'Subtotal',
  total: 'Total',
  amount: 'Monto',
  base: 'Base',
  proposedBase: 'Base propuesta',
  baseDifference: 'Diferencia de la base',
  countedCash: 'Efectivo contado',
  expectedCash: 'Efectivo esperado',
  difference: 'Diferencia',
  balance: 'Saldo por cobrar',
  reason: 'Motivo',
  reference: 'Referencia',
  notes: 'Nota',
  closingNote: 'Nota del cierre',
  expenseDate: 'Fecha del gasto',
  lender: 'Prestamista',
  principal: 'Capital',
  loanDate: 'Fecha del préstamo',
  disbursedOn: 'Fecha de la entrada',
  disbursedAmount: 'Plata entregada',
  interest: 'Intereses y otros cobros',
  capital: 'Capital',
  payOff: 'Pagar todo',
  saleDate: 'Fecha de la venta',
  purchaseDate: 'Fecha de la compra',
  dueDate: 'Vencimiento',
  paidDate: 'Fecha de pago',
  cancelledAt: 'Anulada el',
  closedAt: 'Cerrado el',
  closedBy: 'Cerró',
  openedAt: 'Abierto el',
  paymentDate: 'Fecha del pago',
  discountDate: 'Fecha de la rebaja',
  frequency: 'Frecuencia',
  kind: 'Tipo de plan',
  finalDate: 'Fecha final',
  installmentAmount: 'Valor de la cuota',
  firstDate: 'Primera fecha',
  installments: 'Número de cuotas',
  monthlyRate: 'Tasa mensual',
  items: 'Productos',
  payments: 'Pagos',
  receipts: 'Soportes',
  shortages: 'Faltantes de stock',
  entries: 'Entradas automáticas',
  costChanges: 'Costo promedio',
  previousCost: 'Costo anterior',
  newCost: 'Costo nuevo',
  closedSessions: 'Sesiones cerradas',
  disconnectedAssistants: 'Asistentes desconectados',
  report: 'Reporte',
  filters: 'Filtros',
  from: 'Desde',
  to: 'Hasta',
  period: 'Período',
  clientId: 'Asistente',
  channel: 'Canal',
  businessCatalogs: 'Catálogos creados',
  dueNoticeEnabled: 'Aviso por correo',
};

const MONEY_KEYS = new Set([
  'salePrice',
  'costPrice',
  'unitPrice',
  'unitCost',
  'listPrice',
  'subtotal',
  'total',
  'amount',
  'installmentAmount',
  'principal',
  'disbursedAmount',
  'interest',
  'capital',
  'base',
  'proposedBase',
  'baseDifference',
  'countedCash',
  'expectedCash',
  'difference',
  'balance',
  'previousCost',
  'newCost',
  'price',
  'cost',
]);

const ENUM_LABELS: Record<string, string> = {
  OWNER: 'Propietario',
  ADMIN: 'Administrador',
  PAID: 'Pagada',
  PENDING: 'Pendiente',
  OVERDUE: 'Vencida',
  CANCELLED: 'Anulada',
  RECEIVED: 'Recibida',
  OPEN: 'Abierto',
  CLOSING: 'En cierre',
  CLOSED: 'Cerrado',
  CREDIT: 'A crédito',
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  DEPOSIT: 'Ingreso',
  WITHDRAWAL: 'Retiro',
  REFUND: 'Devolución',
  IN: 'Entrada',
  OUT: 'Salida',
  ADJUSTMENT: 'Ajuste',
  ONCE: 'Una sola vez',
  DAILY: 'Diaria',
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
  EQUAL: 'Cuotas iguales',
  INTEREST_ONLY: 'Solo intereses',
};

const LOGIN_FAILURES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Clave equivocada',
  ACCESS_DENIED: 'Acceso negado: la cuenta, el negocio o la tienda no están activos',
  UNKNOWN_USER: 'Correo que no es de ninguna persona',
};

export const loginFailure = (reason: string): string | undefined =>
  Object.hasOwn(LOGIN_FAILURES, reason) ? LOGIN_FAILURES[reason] : undefined;

const dateTime = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const money = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

const plain = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 });

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export const shiftName = (registerName: string, openedAt: Date): string =>
  `${registerName} · ${dateTime.format(openedAt)}`;

export type Names = ReadonlyMap<string, string>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const fieldLabel = (key: string): string => FIELD_LABELS[key] ?? key;

const day = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;

export function formatAuditValue(key: string, value: unknown, names: Names): string {
  if (value === null || value === undefined) return EMPTY;
  if (value === HIDDEN) return HIDDEN_LABEL;
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number') return MONEY_KEYS.has(key) ? money.format(value) : plain.format(value);
  if (typeof value === 'string') {
    if (UUID.test(value)) return names.get(value) ?? MISSING_LABEL;
    if (ISO_INSTANT.test(value)) return dateTime.format(new Date(value));
    if (ISO_DAY.test(value)) return day(value);
    const failure = key === 'reason' ? loginFailure(value) : undefined;
    if (failure) return failure;
    if (key === 'report' && isExcelReport(value)) return EXCEL_REPORTS[value].label;
    return Object.hasOwn(ENUM_LABELS, value) ? (ENUM_LABELS[value] as string) : value;
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? EMPTY : value.map((item) => formatElement(item, names)).join('; ');
  }
  if (isObject(value)) return formatElement(value, names);
  return EMPTY;
}

function formatElement(item: unknown, names: Names): string {
  if (!isObject(item)) return formatAuditValue('', item, names);
  const { productId, quantity } = item;
  if (typeof productId === 'string' && typeof quantity === 'number') {
    const priced = typeof item.unitPrice === 'number' ? ` a ${money.format(item.unitPrice)}` : '';
    return `${quantity} × ${formatAuditValue('productId', productId, names)}${priced}`;
  }
  return Object.entries(item)
    .map(([key, value]) => `${fieldLabel(key).toLowerCase()}: ${formatAuditValue(key, value, names)}`)
    .join(', ');
}

export interface AuditChangeView {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
}

export function changesOf(oldValues: unknown, newValues: unknown, names: Names): AuditChangeView[] {
  const before = isObject(oldValues) ? oldValues : {};
  const after = isObject(newValues) ? newValues : {};
  const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])];
  return keys.map((field) => ({
    field,
    label: fieldLabel(field),
    before: field in before ? formatAuditValue(field, before[field], names) : null,
    after: field in after ? formatAuditValue(field, after[field], names) : null,
  }));
}

export function uuidsIn(value: unknown): string[] {
  if (typeof value === 'string') return UUID.test(value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(uuidsIn);
  if (isObject(value)) return Object.values(value).flatMap(uuidsIn);
  return [];
}
