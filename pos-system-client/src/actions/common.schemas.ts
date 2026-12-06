import { z } from 'zod';
import type { Actor } from '@/lib/auth/actor';
import { ActorError } from '@/lib/auth/actor-error';

/**
 * Shared input building blocks for server actions. Zod objects strip unknown
 * keys, so tenancy/identity fields sent by the client never reach Prisma.
 */
export const idSchema = z.string().regex(/^[0-9a-f-]{36}$/i, 'ID inválido');
export const money = z.number().finite().nonnegative().max(9_999_999_999.99);
export const stockQuantity = z.number().int().nonnegative().max(1_000_000_000);
export const name = z.string().trim().min(1, 'El nombre es requerido').max(255);
export const shortText = z.string().trim().max(255);
export const longText = z.string().trim().max(2000);

/**
 * Optional short text. Forms send `''` for a blank field, so empty or
 * whitespace-only values are stored as `null`. This matters for the values
 * under a per-organization unique index (barcode, SKU, email, document, tax
 * id): otherwise two records without the value would collide.
 */
export const optionalText = shortText
  .nullish()
  .transform((value) => (value === '' ? null : value));

/** How many rows a ranking returns. */
export const topLimitSchema = z.number().int().positive().max(100);

/** Date or ISO string from the client. */
export const dateInput = z.coerce.date();

/**
 * Business-day boundary for reports and the dashboard: a `Date` or a string.
 * The value is kept as sent because a date-only string (`YYYY-MM-DD`) means
 * that business day literally (see `toBusinessDayKey` in `@/lib/time`), while
 * coercing it to a `Date` would read it as UTC midnight (the previous day in
 * Bogota).
 */
export const businessDateInput = z.union([
  z.date().refine((date) => !Number.isNaN(date.getTime()), 'Fecha inválida'),
  z.string().trim().max(40).refine((value) => !Number.isNaN(Date.parse(value)), 'Fecha inválida'),
]);

/** An ADMIN (administrador) works only in its assigned store; without one it cannot sell or read sales. */
export const NO_ASSIGNED_STORE_MESSAGE = 'No tienes una tienda asignada. Pide al propietario que te asigne una';

/**
 * Store an ADMIN works in. Throws FORBIDDEN when it has no assigned store.
 */
export const requireAssignedStore = (actor: Actor): string => {
  if (!actor.storeId) throw new ActorError('FORBIDDEN', NO_ASSIGNED_STORE_MESSAGE);
  return actor.storeId;
};

/**
 * Store a sales read is limited to: an ADMIN only sees its assigned store,
 * whatever the client asks (403 without one); the OWNER gets the store it
 * asked for (always inside its own organization, which the query filters
 * separately).
 */
export const scopedStoreId = (actor: Actor, requested?: string | null): string | undefined =>
  actor.role === 'ADMIN' ? requireAssignedStore(actor) : requested ?? undefined;

export const paginationSchema = z
  .object({
    page: z.number().int().positive().max(100_000).optional(),
    limit: z.number().int().positive().max(200).optional(),
  })
  .optional();

export type PaginationInput = z.input<typeof paginationSchema>;

/** Rows a list returns when the client does not ask for a page size. */
export const DEFAULT_PAGE_SIZE = 50;

/**
 * `skip`/`take` for a list: every list that grows (sales, purchases, stock
 * movements, customers) reads one page, never the whole table. Returns null
 * when the pagination input is invalid.
 */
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

/** First Zod issue as a user-facing message. */
export const firstIssue = (error: z.ZodError, fallback = 'Datos inválidos') =>
  error.issues[0]?.message ?? fallback;
