import { z } from 'zod';
import { dateInput, idSchema, longText, money } from '../common.schemas';
import { SEARCH_MAX_LENGTH } from '../../lib/search-limit';

const quantity = z.number().int().positive('La cantidad debe ser mayor a 0').max(1_000_000);
const unitPrice = money;

export const purchaseItemInputSchema = z.object({
  productId: idSchema,
  quantity,
  unitPrice,
});

export const createPurchaseInputSchema = z.object({
  purchaseData: z.object({
    supplierId: idSchema,
    purchaseDate: dateInput.optional(),
    notes: longText.nullish(),
  }),
  purchaseItems: z.array(purchaseItemInputSchema).min(1, 'La compra debe tener al menos un artículo').max(500),
});

export const cancelReasonSchema = longText.optional();

export const purchaseFiltersSchema = z
  .object({
    supplierId: idSchema.optional(),
    status: z.enum(['PENDING', 'RECEIVED', 'CANCELLED']).optional(),
    dateFrom: dateInput.optional(),
    dateTo: dateInput.optional(),
    search: z.string().trim().max(SEARCH_MAX_LENGTH).optional(),
    minAmount: money.optional(),
    maxAmount: money.optional(),
  })
  .optional();
export type CreatePurchaseInput = z.input<typeof createPurchaseInputSchema>;
export type PurchaseFiltersInput = z.input<typeof purchaseFiltersSchema>;
