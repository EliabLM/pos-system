import type { BetterAuthPlugin } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import {
  ALREADY_IN_ORGANIZATION_MESSAGE,
  REMOVED_USER_MESSAGE,
  UNAVAILABLE_INVITATION_STORE_MESSAGE,
} from '../../domain/auth-messages.js';

const CONFLICT_TYPE = 'urn:pos-agil:problem:conflict';

export function withMembershipRules(
  db: PrismaClient,
  transactions: Pick<PrismaClient, '$transaction'>,
): PrismaClient {
  return db.$extends({
    query: {
      membership: {
        create({ args }) {
          return transactions.$transaction(async (tx) => {
            const data = args.data as Prisma.MembershipUncheckedCreateInput;
            const [user] = await tx.$queryRaw<{ isDeleted: boolean; email: string }[]>`
              SELECT is_deleted AS "isDeleted", email FROM users WHERE id = ${data.userId}::uuid FOR UPDATE`;
            if (user?.isDeleted) throw conflict(REMOVED_USER_MESSAGE);
            const joined = await tx.membership.findFirst({
              where: { userId: data.userId, deletedAt: null },
              select: { id: true },
            });
            if (joined) throw conflict(ALREADY_IN_ORGANIZATION_MESSAGE);
            const defaultStoreId = user
              ? await invitedStoreId(tx, { organizationId: data.organizationId, email: user.email })
              : null;
            return tx.membership.create({ ...args, data: { ...data, defaultStoreId } });
          }, { maxWait: 10_000, timeout: 30_000 });
        },
      },
    },
  }) as unknown as PrismaClient;
}

async function invitedStoreId(
  tx: Prisma.TransactionClient,
  { organizationId, email }: { organizationId: string; email: string },
): Promise<string | null> {
  const invitation = await tx.invitation.findFirst({
    where: { organizationId, email: email.toLowerCase(), status: 'accepted' },
    orderBy: { updatedAt: 'desc' },
    select: { storeId: true },
  });
  if (!invitation?.storeId) return null;
  const [store] = await tx.$queryRaw<{ id: string; available: boolean }[]>`
    SELECT id, is_active AND NOT is_deleted AS available FROM stores
    WHERE id = ${invitation.storeId}::uuid AND organization_id = ${organizationId}::uuid FOR SHARE`;
  if (!store) return null;
  if (!store.available) throw conflict(UNAVAILABLE_INVITATION_STORE_MESSAGE);
  return store.id;
}

function conflict(message: string): APIError {
  return new APIError('CONFLICT', {
    type: CONFLICT_TYPE,
    title: 'Conflicto',
    status: 409,
    detail: message,
    message,
  });
}

export const problemContentType = {
  id: 'problem-content-type',
  async onResponse(response) {
    if (response.status !== 409) return;
    const body = (await response.clone().json().catch(() => null)) as { type?: unknown } | null;
    if (body?.type !== CONFLICT_TYPE) return;
    const headers = new Headers(response.headers);
    headers.set('content-type', 'application/problem+json');
    return { response: new Response(response.body, { status: response.status, headers }) };
  },
} satisfies BetterAuthPlugin;
