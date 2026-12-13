import type { Prisma } from '../../generated/prisma/client.js';
import { RuleError } from '../../domain/errors.js';

export const REMOVED_ACCOUNT_MESSAGE = 'Esta cuenta está dada de baja y no puede vender ni anular ventas';
export const REMOVED_ACCOUNT_SHIFT_MESSAGE = 'Esta cuenta está dada de baja y no puede abrir un turno';

export async function holdAccount(tx: Prisma.TransactionClient, userId: string): Promise<{ isDeleted: boolean }> {
  const [user] = await tx.$queryRaw<{ isDeleted: boolean }[]>`
    SELECT is_deleted AS "isDeleted" FROM users WHERE id = ${userId}::uuid FOR KEY SHARE`;
  return { isDeleted: user?.isDeleted ?? true };
}

export async function assertAccountNotRemoved(
  tx: Prisma.TransactionClient,
  userId: string,
  message: string = REMOVED_ACCOUNT_MESSAGE,
): Promise<void> {
  if ((await holdAccount(tx, userId)).isDeleted) throw new RuleError('FORBIDDEN', message);
}
