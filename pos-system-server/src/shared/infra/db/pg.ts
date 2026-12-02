import { Pool } from 'pg';

/**
 * Minimal database probe for readiness (Fase 1 skeleton). The server does not
 * own domain queries yet; when Fase 2 lands the server's Prisma client, this
 * module is the only place that changes (same `ReadinessCheck` signature).
 *
 * The pool is created lazily so importing the app never opens connections (tests
 * and `tsc` run without a database) and a missing DATABASE_URL is a 503, not a
 * crash at import time.
 */
export function createDatabaseCheck(
  databaseUrl: string | undefined,
  connectionTimeoutMs = 3000,
): () => Promise<void> {
  let pool: Pool | null = null;

  return async () => {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is not configured');
    }
    pool ??= new Pool({
      connectionString: databaseUrl,
      max: 1,
      connectionTimeoutMillis: connectionTimeoutMs,
      idleTimeoutMillis: 30_000,
    });
    // Idle connections can die (Postgres restart, network drop). node-postgres
    // emits 'error' on the pool and, with no listener, Node exits the process:
    // a database blip would take the whole API down. The next check opens a
    // fresh connection and answers 503 while the database is unreachable.
    pool.on('error', () => undefined);
    await pool.query('SELECT 1');
  };
}
