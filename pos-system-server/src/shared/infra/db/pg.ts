import { Pool } from 'pg';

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
    pool.on('error', () => undefined);
    await pool.query('SELECT 1');
  };
}
