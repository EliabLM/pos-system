import { z } from 'zod';

/**
 * Input contracts for sales actions. Zod objects strip unknown keys, so
 * fields such as `organizationId`, `userId`, `subtotal` or `total` sent by
 * the client never reach Prisma: tenancy and identity come from the actor.
 */
const id = z.string().regex(/^[0-9a-f-]{36}$/i, 'ID inválido');
const money = z
  .number('El monto debe ser un número')
  .finite('El monto debe ser un número')
  .nonnegative('El monto no puede ser negativo')
  .max(9_999_999_999.99, 'El monto es demasiado grande');
const quantity = z
  .number('La cantidad debe ser un número')
  .int('La cantidad debe ser un número entero')
  .positive('La cantidad debe ser mayor a 0')
  .max(1_000_000, 'La cantidad es demasiado grande');
const shortText = z.string().trim().max(255, 'El texto no puede superar 255 caracteres');
const longText = z.string().trim().max(2000, 'El texto no puede superar 2000 caracteres');
const saleStatus = z.enum(['PAID', 'PENDING', 'OVERDUE', 'CANCELLED']);

export const idSchema = id;

export const saleItemInputSchema = z.object({
  productId: id,
  unitMeasureId: id.nullish(),
  quantity,
  /** Solo el propietario puede fijar otro precio; si falta, se usa el precio del producto. */
  unitPrice: money.optional(),
});

export const salePaymentInputSchema = z.object({
  paymentMethodId: id,
  amount: money.positive('El monto del pago debe ser mayor a 0'),
  reference: shortText.nullish(),
  notes: longText.nullish(),
  paymentDate: z.coerce.date().optional(),
});

export const createSaleInputSchema = z.object({
  saleData: z.object({
    storeId: id,
    sellerId: id,
    customerId: id.nullish(),
    status: z.enum(['PAID', 'PENDING']).default('PAID'),
    saleDate: z.coerce.date().optional(),
    dueDate: z.coerce.date().nullish(),
    notes: longText.nullish(),
  }),
  saleItems: z.array(saleItemInputSchema).min(1, 'La venta debe tener al menos un artículo').max(500),
  salePayments: z.array(salePaymentInputSchema).max(50).optional(),
  /** Solo el propietario: aprueba vender lo que falte (#328). */
  approveWithoutStock: z.boolean().optional(),
});

export const saleFiltersSchema = z
  .object({
    storeId: id.optional(),
    customerId: id.optional(),
    userId: id.optional(),
    status: saleStatus.optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    search: z.string().trim().max(100).optional(),
    minAmount: money.optional(),
    maxAmount: money.optional(),
  })
  .optional();

export const paginationSchema = z
  .object({
    page: z.number().int().positive().max(100_000).optional(),
    limit: z.number().int().positive().max(200).optional(),
  })
  .optional();

/** The sales table pages by cursor: `nextCursor` of the previous page. */
export const saleCursorSchema = z
  .object({
    cursor: z.string().max(200).optional(),
    limit: z.number().int().positive().max(200).optional(),
  })
  .optional();

export const updateSaleInputSchema = z.object({
  customerId: id.nullish(),
  status: saleStatus.optional(),
  dueDate: z.coerce.date().nullish(),
  paidDate: z.coerce.date().nullish(),
  notes: longText.nullish(),
});

export const analyticsInputSchema = z.object({
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  storeId: id.optional(),
});

export const updateSalePaymentInputSchema = z.object({
  amount: money.positive().optional(),
  reference: shortText.nullish(),
  notes: longText.nullish(),
  paymentDate: z.coerce.date().optional(),
});

export type CreateSaleInput = z.input<typeof createSaleInputSchema>;
export type SaleFiltersInput = z.input<typeof saleFiltersSchema>;
export type PaginationInput = z.input<typeof paginationSchema>;
export type SaleCursorInput = z.input<typeof saleCursorSchema>;
export type UpdateSaleInput = z.input<typeof updateSaleInputSchema>;
export type SalePaymentInput = z.input<typeof salePaymentInputSchema>;
export type UpdateSalePaymentInput = z.input<typeof updateSalePaymentInputSchema>;
