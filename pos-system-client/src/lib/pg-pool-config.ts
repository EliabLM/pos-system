import type { PoolConfig } from 'pg';

/**
 * node-postgres pool settings equivalent to what Prisma 6 did on its own (#239).
 * The Prisma URL parameters `connection_limit`, `pool_timeout` and `schema` are
 * not understood by node-postgres, so they are translated here.
 */
export function poolConfig(url: string | undefined): { pool: PoolConfig; schema: string | undefined } {
  const params = url ? new URL(url).searchParams : new URLSearchParams();
  const limit = params.get('connection_limit');
  return {
    pool: {
      connectionString: url,
      ...(limit ? { max: Number(limit) } : {}),
      // node-postgres waits forever by default.
      connectionTimeoutMillis: Number(params.get('pool_timeout') ?? 10) * 1000,
      idleTimeoutMillis: 300_000,
      // As with Prisma 6, idle connections do not keep a script or a test alive.
      allowExitOnIdle: true,
      // The adapter sends and reads dates without an offset: any other session
      // time zone would shift every timestamptz.
      options: '-c TimeZone=UTC',
    },
    schema: params.get('schema') ?? undefined,
  };
}
