import type { PrismaClient } from '../../generated/prisma/client.js';
import { createPrismaClient } from './prisma-client.js';
import { currentTenantId } from '../../application/tenant-context.js';
import { scopeClient, systemSetting, tenantSetting } from './tenant-db.js';

/**
 * One PrismaClient (connection pool) per module graph. Outside production it is
 * cached on `globalThis` so that Next.js hot reload (dev) reuses one pool
 * instead of opening a new one per reload.
 *
 * In production it is NOT shared through `globalThis`: Next bundles route
 * handlers and server actions in different layers, each with its own copy of
 * the generated client. A client created by another layer returns objects
 * (Decimal, Prisma errors) that fail `instanceof` against this layer's classes.
 */
const globalForPrisma = globalThis as unknown as { __posPrisma?: PrismaClient };

const base: PrismaClient = globalForPrisma.__posPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__posPrisma = base;

/** Organization data: only the rows of the actor's organization (#26). */
export const prisma: PrismaClient = scopeClient(base, () => {
  const tenantId = currentTenantId();
  return tenantId ? tenantSetting(tenantId) : null;
});

/**
 * Every organization. Only for what runs before (or across) the tenant: Better
 * Auth, resolving the actor, invitation links, onboarding and the checks on the
 * global user identity. The files allowed to import it are listed in
 * pos-system-client/test/system-db-guard.test.mjs.
 */
export const systemDb: PrismaClient = scopeClient(base, systemSetting);
