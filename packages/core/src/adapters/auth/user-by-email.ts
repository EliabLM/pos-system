import type { PrismaClient } from '../../generated/prisma/client.js';

type UserReader = Pick<PrismaClient, 'user'>;

function emailOnly(where: unknown): string | null {
  if (typeof where !== 'object' || where === null) return null;
  const keys = Object.keys(where);
  const { email } = where as { email?: unknown };
  return keys.length === 1 && typeof email === 'string' ? email : null;
}

export function withUserUpdatesByEmail(db: PrismaClient, reader: UserReader): PrismaClient {
  return db.$extends({
    query: {
      user: {
        async update({ args, query }) {
          const email = emailOnly(args.where);
          if (email === null) return query(args);
          const user = await reader.user.findFirst({
            where: { email, deletedAt: null },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
          return query({ ...args, where: { id: user?.id ?? '00000000-0000-0000-0000-000000000000' } });
        },
      },
    },
  }) as unknown as PrismaClient;
}
