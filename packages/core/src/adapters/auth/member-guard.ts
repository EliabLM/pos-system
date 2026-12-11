import type { BetterAuthPlugin } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { REMOVED_USER_MESSAGE } from '../../domain/auth-messages.js';

const CONFLICT_TYPE = 'urn:pos-agil:problem:conflict';

/**
 * Nobody given a baja joins an organization (#408). The organization plugin
 * creates the membership of an accepted invitation after its hooks ran, so the
 * check lives in that write: it locks the person's row, as the baja does, and
 * reads it in the transaction that inserts. Throwing here makes the plugin leave
 * the invitation pending. The answer is a problem of RFC 9457 that keeps the
 * `message` Better Auth's clients read.
 */
export function withoutRemovedMembers(db: PrismaClient): PrismaClient {
  return db.$extends({
    query: {
      membership: {
        create({ args }) {
          return db.$transaction(async (tx) => {
            // A membership written by Better Auth carries the plain `userId`.
            const { userId } = args.data as { userId: string };
            const [user] = await tx.$queryRaw<{ isDeleted: boolean }[]>`
              SELECT is_deleted AS "isDeleted" FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
            if (user?.isDeleted) {
              throw new APIError('CONFLICT', {
                type: CONFLICT_TYPE,
                title: 'Conflicto',
                status: 409,
                detail: REMOVED_USER_MESSAGE,
                message: REMOVED_USER_MESSAGE,
              });
            }
            return tx.membership.create(args);
          });
        },
      },
    },
  }) as unknown as PrismaClient;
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
