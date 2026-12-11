import type { BetterAuthPlugin } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { REMOVED_USER_MESSAGE, UNAVAILABLE_INVITATION_STORE_MESSAGE } from '../../domain/auth-messages.js';

const CONFLICT_TYPE = 'urn:pos-agil:problem:conflict';

/**
 * Rules of the membership of an accepted invitation. The organization plugin
 * creates it after its hooks ran, so they live in that write: each row they read
 * is locked in the transaction that inserts.
 *
 * - Nobody given a baja joins an organization (#408): it locks the person's row,
 *   as the baja does.
 * - Nobody joins with a store deactivated or deleted since the invitation
 *   (#414). The membership is born with the invitation's store (#89), so it never
 *   exists without it.
 *
 * Throwing here makes the plugin leave the invitation pending. The answer is a
 * problem of RFC 9457 that keeps the `message` Better Auth's clients read.
 */
export function withMembershipRules(db: PrismaClient): PrismaClient {
  return db.$extends({
    query: {
      membership: {
        create({ args }) {
          return db.$transaction(async (tx) => {
            // A membership written by Better Auth carries the plain ids.
            const data = args.data as Prisma.MembershipUncheckedCreateInput;
            const [user] = await tx.$queryRaw<{ isDeleted: boolean; email: string }[]>`
              SELECT is_deleted AS "isDeleted", email FROM users WHERE id = ${data.userId}::uuid FOR UPDATE`;
            if (user?.isDeleted) throw conflict(REMOVED_USER_MESSAGE);
            const defaultStoreId = user
              ? await invitedStoreId(tx, { organizationId: data.organizationId, email: user.email })
              : null;
            return tx.membership.create({ ...args, data: { ...data, defaultStoreId } });
          });
        },
      },
    },
  }) as unknown as PrismaClient;
}

/**
 * Store of the invitation being accepted, which the plugin marked as such right
 * before creating the membership: the latest accepted one of that e-mail. null
 * for an invitation without a store (older than #89) or with one of another
 * organization, which is never assigned.
 */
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
  // FOR SHARE: deactivating or deleting the store waits for this membership.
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

/** Better Auth sends every error as `application/json`: this names the problem above as one. */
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
