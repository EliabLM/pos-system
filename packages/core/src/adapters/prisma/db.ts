import type { PrismaClient } from '../../generated/prisma/client.js';
import { createPrismaClient } from './prisma-client.js';
import { currentTenantId } from '../../application/tenant-context.js';
import { scopeClient, systemSetting, tenantSetting } from './tenant-db.js';

const globalForPrisma = globalThis as unknown as { __posPrisma?: PrismaClient };

const base: PrismaClient = globalForPrisma.__posPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__posPrisma = base;

export const prisma: PrismaClient = scopeClient(base, () => {
  const tenantId = currentTenantId();
  return tenantId ? tenantSetting(tenantId) : null;
});

export const systemDb: PrismaClient = scopeClient(base, systemSetting);
