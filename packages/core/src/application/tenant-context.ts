import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Organization of the current request (#26). The actor resolver fills it and the
 * Prisma client reads it to set `app.tenant_id`, which the RLS policies check.
 * Server only.
 */
interface TenantScope {
  tenantId: string | null;
}

// On globalThis: the dev server keeps one Prisma client across reloads and
// bundle layers, and every copy of this module must share its storage.
const globalForTenant = globalThis as unknown as { __posTenantScope?: AsyncLocalStorage<TenantScope> };
const storage = (globalForTenant.__posTenantScope ??= new AsyncLocalStorage<TenantScope>());

/**
 * Opens an empty scope for the caller and everything it awaits afterwards. It
 * only reaches the caller when it runs BEFORE the first `await` of the function
 * that opens it; fill `tenantId` once the organization is known.
 */
export function openTenantScope(): TenantScope {
  const scope: TenantScope = { tenantId: null };
  storage.enterWith(scope);
  return scope;
}

export const currentTenantId = (): string | null => storage.getStore()?.tenantId ?? null;

/** Runs `work` as one organization, for code without an actor yet (onboarding, tests). */
export const runAsTenant = <T>(tenantId: string, work: () => Promise<T>): Promise<T> =>
  // `await` inside the scope: Prisma queries only start when awaited.
  storage.run({ tenantId }, async () => await work());
