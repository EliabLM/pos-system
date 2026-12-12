import { z } from 'zod';
import type { Actor } from '@/lib/auth/actor';
import { ActorError } from '@pos/core/actor-error';

export const idSchema = z.string().regex(/^[0-9a-f-]{36}$/i, 'ID inválido');
export const money = z.number().finite().nonnegative().max(9_999_999_999.99);
export const stockQuantity = z.number().int().nonnegative().max(1_000_000_000);
export const name = z.string().trim().min(1, 'El nombre es requerido').max(255);
export const shortText = z.string().trim().max(255);
export const longText = z.string().trim().max(2000);

export const optionalText = shortText
  .nullish()
  .transform((value) => (value === '' ? null : value));

export const topLimitSchema = z.number().int().positive().max(100);

export const dateInput = z.coerce.date();

export const businessDateInput = z.union([
  z.date().refine((date) => !Number.isNaN(date.getTime()), 'Fecha inválida'),
  z.string().trim().max(40).refine((value) => !Number.isNaN(Date.parse(value)), 'Fecha inválida'),
]);

export const NO_ASSIGNED_STORE_MESSAGE = 'No tienes una tienda asignada. Pide al propietario que te asigne una';

export const requireAssignedStore = (actor: Actor): string => {
  if (!actor.storeId) throw new ActorError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  return actor.storeId;
};

export const scopedStoreId = (actor: Actor, requested?: string | null): string | undefined =>
  actor.role === 'ADMIN' ? requireAssignedStore(actor) : requested ?? undefined;

export const paginationSchema = z
  .object({
    page: z.number().int().positive().max(100_000).optional(),
    limit: z.number().int().positive().max(200).optional(),
  })
  .optional();

export type PaginationInput = z.input<typeof paginationSchema>;

export const DEFAULT_PAGE_SIZE = 50;

export const pageArgs = (
  input?: PaginationInput,
  defaultLimit: number = DEFAULT_PAGE_SIZE
): { skip: number; take: number } | null => {
  const parsed = paginationSchema.safeParse(input);
  if (!parsed.success) return null;
  const page = parsed.data?.page ?? 1;
  const take = parsed.data?.limit ?? defaultLimit;
  return { skip: (page - 1) * take, take };
};

export const invalidInput = (message = 'Datos inválidos') =>
  ({ status: 400, message, data: null }) as const;

export const internalError = () =>
  ({ status: 500, message: 'Error interno del servidor', data: null }) as const;

export const firstIssue = (error: z.ZodError, fallback = 'Datos inválidos') =>
  error.issues[0]?.message ?? fallback;
