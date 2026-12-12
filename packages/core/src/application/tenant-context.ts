import { AsyncLocalStorage } from 'node:async_hooks';

interface TenantScope {
  tenantId: string | null;
}

const globalForTenant = globalThis as unknown as { __posTenantScope?: AsyncLocalStorage<TenantScope> };
const storage = (globalForTenant.__posTenantScope ??= new AsyncLocalStorage<TenantScope>());

export function openTenantScope(): TenantScope {
  const scope: TenantScope = { tenantId: null };
  storage.enterWith(scope);
  return scope;
}

export const currentTenantId = (): string | null => storage.getStore()?.tenantId ?? null;

export const runAsTenant = <T>(tenantId: string, work: () => Promise<T>): Promise<T> =>
  storage.run({ tenantId }, async () => await work());
