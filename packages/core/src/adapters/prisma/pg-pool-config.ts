import type { PoolConfig } from 'pg';

export function poolConfig(url: string | undefined): { pool: PoolConfig; schema: string | undefined } {
  const params = url ? new URL(url).searchParams : new URLSearchParams();
  const limit = params.get('connection_limit');
  return {
    pool: {
      connectionString: url,
      ...(limit ? { max: Number(limit) } : {}),
      connectionTimeoutMillis: Number(params.get('pool_timeout') ?? 10) * 1000,
      idleTimeoutMillis: 300_000,
      allowExitOnIdle: true,
      options: '-c TimeZone=UTC',
    },
    schema: params.get('schema') ?? undefined,
  };
}
