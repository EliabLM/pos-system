import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';

/**
 * Idempotent writes (ADR 0003). A client sends an `Idempotency-Key` (a UUID per
 * attempt) with a write; a retry with the same key and the same request gets the
 * stored answer back without the write running again.
 *
 * The key is claimed, the write runs and its answer is stored in ONE
 * transaction:
 * - a second request with the same key waits on the unique index until the
 *   first commits, then reads its answer (or, if the first failed, runs);
 * - a write that fails rolls the key back with it, so a retry runs again.
 *
 * Keys are per organization and person, and count for 24 hours.
 */
export const IDEMPOTENCY_TTL_HOURS = 24;

export const KEY_REUSED_MESSAGE = 'Esta Idempotency-Key ya se usó con otra petición';

export interface IdempotentRequest {
  /** The `Idempotency-Key` header, already checked to be a UUID. */
  key: string;
  /** Names the write (`openShift`): the same key on another write is another request. */
  operation: string;
  /** The validated input of the write. */
  payload: unknown;
}

/** What the entry answers: replayed as is. The body must be plain JSON. */
export interface IdempotentResponse {
  status: number;
  body: unknown;
}

/** JSON with its object keys sorted: the same body hashes the same in any order. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, canonical(item)]),
  );
}

const hashOf = ({ operation, payload }: IdempotentRequest) =>
  createHash('sha256').update(JSON.stringify(canonical({ operation, payload }))).digest('hex');

type TransactionOptions = Parameters<PrismaClient['$transaction']>[1];

/**
 * Runs `work` once per key. `db` is the tenant client of the entry (`prisma`),
 * called after `requireActor()` so the transaction carries the organization.
 */
export async function runIdempotent<Response extends IdempotentResponse>(
  db: PrismaClient,
  actor: Actor,
  request: IdempotentRequest,
  work: (tx: Prisma.TransactionClient) => Promise<Response>,
  options: TransactionOptions = { maxWait: 10_000, timeout: 30_000 },
): Promise<Response> {
  const requestHash = hashOf(request);
  const owner = { organizationId: actor.organizationId, userId: actor.userId };

  return db.$transaction(async (tx) => {
    // Expired keys of this person go first, so an old key can be used again.
    await tx.idempotencyKey.deleteMany({
      where: { ...owner, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_HOURS * 3_600_000) } },
    });
    // ON CONFLICT DO NOTHING: waits for a concurrent request with this key.
    const claimed = await tx.idempotencyKey.createMany({
      data: [{ ...owner, key: request.key, requestHash }],
      skipDuplicates: true,
    });

    if (claimed.count === 0) {
      const stored = await tx.idempotencyKey.findFirstOrThrow({
        where: { ...owner, key: request.key },
        select: { requestHash: true, responseStatus: true, responseBody: true },
      });
      if (stored.requestHash !== requestHash || stored.responseStatus === null) {
        throw new RuleError('INVALID', KEY_REUSED_MESSAGE);
      }
      return { status: stored.responseStatus, body: stored.responseBody } as unknown as Response;
    }

    const response = await work(tx);
    // What the client reads is the JSON: store and answer exactly that.
    const body = JSON.parse(JSON.stringify(response.body)) as Prisma.InputJsonValue;
    await tx.idempotencyKey.update({
      where: { organizationId_userId_key: { ...owner, key: request.key } },
      data: { responseStatus: response.status, responseBody: body },
    });
    return { ...response, body };
  }, options);
}

/**
 * The answer already stored for this request (same key, operation and payload)
 * of the actor that has not expired, or null: the same key used for another
 * request has no answer here. For an entry that must refuse a stale request but
 * still owes the answer of one that went through (the assistant's expired
 * confirmation key, #334).
 */
export async function findStoredResponse(
  db: Pick<PrismaClient, 'idempotencyKey'>,
  actor: Actor,
  request: IdempotentRequest,
): Promise<IdempotentResponse | null> {
  const stored = await db.idempotencyKey.findFirst({
    where: {
      organizationId: actor.organizationId,
      userId: actor.userId,
      key: request.key,
      requestHash: hashOf(request),
      createdAt: { gte: new Date(Date.now() - IDEMPOTENCY_TTL_HOURS * 3_600_000) },
      responseStatus: { not: null },
    },
    select: { responseStatus: true, responseBody: true },
  });
  if (!stored || stored.responseStatus === null) return null;
  return { status: stored.responseStatus, body: stored.responseBody };
}
