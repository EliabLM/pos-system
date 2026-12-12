import type { PrismaClient } from '@pos/core/prisma/client';
import { createPrismaClient } from '@pos/core/prisma-client';
import { scopeClient, tenantSetting } from '@pos/core/tenant-db';

export const ownerDb = (): PrismaClient => createPrismaClient(process.env.DIRECT_URL);

export const appDb = (organizationId: () => string): PrismaClient =>
  scopeClient(createPrismaClient(), () => tenantSetting(organizationId()));
