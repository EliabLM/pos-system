import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

export interface SessionSetting {
  name: 'app.tenant_id' | 'app.is_superadmin';
  value: string;
}

export const tenantSetting = (tenantId: string): SessionSetting => ({ name: 'app.tenant_id', value: tenantId });

export const systemSetting = (): SessionSetting => ({ name: 'app.is_superadmin', value: 'true' });

type TransactionOptions = Parameters<PrismaClient['$transaction']>[1];

const applySetting = (db: Prisma.TransactionClient, setting: SessionSetting) =>
  db.$executeRaw`SELECT set_config(${setting.name}, ${setting.value}, true)`;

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
