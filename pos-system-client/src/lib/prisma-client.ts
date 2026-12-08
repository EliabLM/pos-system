import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { poolConfig } from './pg-pool-config';

/**
 * The only way to build a PrismaClient (app, seed, scripts and tests). Relative
 * imports: it also runs outside Next, without the `@/` alias.
 */
export function createPrismaClient(url: string | undefined = process.env.DATABASE_URL): PrismaClient {
  const { pool, schema } = poolConfig(url);
  return new PrismaClient({ adapter: new PrismaPg(pool, { schema }) });
}
