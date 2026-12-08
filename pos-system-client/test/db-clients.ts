import type { PrismaClient } from '@pos/core/prisma/client';
import { createPrismaClient } from '@pos/core/prisma-client';
import { scopeClient, tenantSetting } from '@pos/core/tenant-db';

/**
 * Database tests run with DATABASE_URL = application role (subject to RLS) and
 * DIRECT_URL = owner/migrator role (#26). Fixtures and cleanup need the owner;
 * the code under test must go through the application role.
 */
export const ownerDb = (): PrismaClient => createPrismaClient(process.env.DIRECT_URL);

/** Application-role client scoped to one organization, as an actor's request is. */
export const appDb = (organizationId: () => string): PrismaClient =>
  scopeClient(createPrismaClient(), () => tenantSetting(organizationId()));
