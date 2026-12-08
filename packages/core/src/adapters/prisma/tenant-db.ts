import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

/**
 * Runs every operation of a Prisma client with a transaction-local PostgreSQL
 * setting that the `tenant_isolation` policies read (#26). `SET LOCAL` only
 * lives inside a transaction, so:
 * - a single query runs in a batch transaction together with the setting;
 * - an interactive transaction sets it once, first, and its `tx` client runs
 *   the rest on that same connection.
 */
export interface SessionSetting {
  name: 'app.tenant_id' | 'app.is_superadmin';
  value: string;
}

export const tenantSetting = (tenantId: string): SessionSetting => ({ name: 'app.tenant_id', value: tenantId });

/** Every organization. Only for auth and onboarding, which run before the tenant is known. */
export const systemSetting = (): SessionSetting => ({ name: 'app.is_superadmin', value: 'true' });

type TransactionOptions = Parameters<PrismaClient['$transaction']>[1];

const applySetting = (db: Prisma.TransactionClient, setting: SessionSetting) =>
  db.$executeRaw`SELECT set_config(${setting.name}, ${setting.value}, true)`;

/**
 * `resolve` is asked on each operation. null = no setting: the policies then
 * match no row (fail closed).
 */
export function scopeClient(base: PrismaClient, resolve: () => SessionSetting | null): PrismaClient {
  const scoped = base.$extends({
    query: {
      async $allOperations({ args, query }) {
        const setting = resolve();
        if (!setting) return query(args);
        const [, result] = await base.$transaction([applySetting(base, setting), query(args)]);
        return result;
      },
    },
  });

  // The transaction runs on the base client: its queries must not open the
  // per-query batch above, which would leave the interactive transaction.
  const interactiveTransaction = <T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: TransactionOptions
  ): Promise<T> => {
    if (typeof work !== 'function') {
      throw new Error('Only interactive transactions keep the tenant setting');
    }
    const setting = resolve();
    return base.$transaction(async (tx) => {
      if (setting) await applySetting(tx, setting);
      return work(tx);
    }, options);
  };

  return new Proxy(scoped, {
    get: (target, property) =>
      property === '$transaction' ? interactiveTransaction : Reflect.get(target, property),
  }) as unknown as PrismaClient;
}
