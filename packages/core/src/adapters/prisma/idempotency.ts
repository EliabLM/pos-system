import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';

export const IDEMPOTENCY_TTL_HOURS = 24;

export const KEY_REUSED_MESSAGE = 'Esta Idempotency-Key ya se usó con otra petición';

export interface IdempotentRequest {
  key: string;
  operation: string;
  payload: unknown;
}

export interface IdempotentResponse {
  status: number;
  body: unknown;
}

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
    await tx.idempotencyKey.deleteMany({
      where: { ...owner, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_HOURS * 3_600_000) } },
    });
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
    const body = JSON.parse(JSON.stringify(response.body)) as Prisma.InputJsonValue;
    await tx.idempotencyKey.update({
      where: { organizationId_userId_key: { ...owner, key: request.key } },
      data: { responseStatus: response.status, responseBody: body },
    });
    return { ...response, body };
  }, options);
}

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
