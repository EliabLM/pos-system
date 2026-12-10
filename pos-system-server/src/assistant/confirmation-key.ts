import { createHmac, hkdfSync, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AssistantOperation } from '@pos/core/assistant-operations';

/**
 * The confirmation key of the assistant (#334, ADR 0004): what `preparar_*`
 * returns and `confirmar` receives, alone. Nothing is stored between the two
 * steps; the key carries it, signed by the API:
 *
 * - the normalized operation (ids, prices and the stock missing at the preview);
 * - who prepared it: the person, the organization and the connection;
 * - when it expires: 10 minutes after the preview;
 * - a UUID of its own, the `Idempotency-Key` of the operation (ADR 0003).
 *
 * Format: `pos1.<payload>.<signature>`, the payload JSON in base64url and its
 * HMAC-SHA256. The signing key is derived (HKDF) from `BETTER_AUTH_SECRET`, so
 * there is no new secret to deploy; rotating that secret voids the keys still
 * pending, which last 10 minutes at most.
 */
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

const VERSION = 'pos1';

const money = z.number().finite();
const id = z.string().min(1);

const operationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sale'),
    sellerId: id,
    customerId: id.nullable(),
    credit: z.boolean(),
    dueDate: z.string().nullable(),
    notes: z.string().nullable(),
    lines: z.array(z.object({ productId: id, quantity: z.int().positive(), unitPrice: money, listPrice: money })).min(1),
    payments: z.array(z.object({ paymentMethodId: id, amount: money })),
    missing: z.array(z.object({ productId: id, units: z.int() })),
  }),
  z.object({ kind: z.literal('payment'), saleId: id, paymentMethodId: id, amount: money, reference: z.string().nullable() }),
  z.object({ kind: z.literal('opening'), cashRegisterId: id, base: money }),
  z.object({
    kind: z.literal('movement'),
    shiftId: id,
    type: z.enum(['DEPOSIT', 'WITHDRAWAL']),
    amount: money,
    reason: z.string(),
  }),
  z.object({
    kind: z.literal('decision'),
    pendingSaleId: id,
    decision: z.enum(['APPROVE', 'REJECT']),
    missing: z.array(z.object({ productId: id, units: z.int() })),
  }),
]) satisfies z.ZodType<AssistantOperation>;

const claimsSchema = z.object({
  /** The `Idempotency-Key` of the operation. */
  key: z.uuid(),
  userId: id,
  organizationId: id,
  /** The assistant connection (the stored consent) it was prepared in. */
  connectionId: id,
  /** Milliseconds since the epoch. */
  expiresAt: z.int(),
  operation: operationSchema,
});

export type ConfirmationClaims = z.output<typeof claimsSchema>;

export interface ConfirmationKeys {
  /** Signs an operation prepared now for this person and connection. */
  issue: (claims: Omit<ConfirmationClaims, 'key' | 'expiresAt'>) => { token: string; claims: ConfirmationClaims };
  /** The claims of a key signed by this API, expired or not; null if it was altered or is not one. */
  read: (token: string) => ConfirmationClaims | null;
  /** True once the key may no longer be confirmed. */
  expired: (claims: ConfirmationClaims) => boolean;
}

export function createConfirmationKeys(secret: string, now: () => number = Date.now): ConfirmationKeys {
  const signingKey = Buffer.from(hkdfSync('sha256', secret, 'pos-agil', 'assistant-confirmation-key/v1', 32));
  const sign = (payload: string) => createHmac('sha256', signingKey).update(`${VERSION}.${payload}`).digest();

  return {
    issue: (input) => {
      const claims: ConfirmationClaims = { ...input, key: randomUUID(), expiresAt: now() + CONFIRMATION_TTL_MS };
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
      return { token: `${VERSION}.${payload}.${sign(payload).toString('base64url')}`, claims };
    },
    read: (token) => {
      const [version, payload, signature, ...rest] = token.trim().split('.');
      if (version !== VERSION || !payload || !signature || rest.length > 0) return null;
      const expected = sign(payload);
      const given = Buffer.from(signature, 'base64url');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      try {
        const parsed = claimsSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
    expired: (claims) => now() >= claims.expiresAt,
  };
}
