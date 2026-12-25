import type { PrismaClient } from '../../generated/prisma/client.js';

type UserReader = Pick<PrismaClient, 'user'>;

function emailOnly(where: unknown): string | null {
  if (typeof where !== 'object' || where === null) return null;
  const keys = Object.keys(where);
  const { email } = where as { email?: unknown };
  return keys.length === 1 && typeof email === 'string' ? email : null;
}

function filtersOnlyByEmail(where: unknown): boolean {
  if (typeof where !== 'object' || where === null) return false;
  const keys = Object.keys(where);
  if (keys.length !== 1) return false;
  const { email, AND } = where as { email?: unknown; AND?: unknown };
  if (email !== undefined) return true;
  return Array.isArray(AND) && AND.length > 0 && AND.every(filtersOnlyByEmail);
}

export function withUserUpdatesByEmail(db: PrismaClient, reader: UserReader): PrismaClient {
  return db.$extends({
    query: {
      user: {
        async findFirst({ args, query }) {
          if (!filtersOnlyByEmail(args.where)) return query(args);
          return query({ ...args, orderBy: [{ isDeleted: 'asc' }, { createdAt: 'desc' }] });
        },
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
