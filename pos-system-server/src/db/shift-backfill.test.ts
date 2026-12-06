import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';

// CC-POS-52 (#101): `prisma migrate deploy` desde cero con ventas previas.
// Necesita un PostgreSQL local descartable con permiso para crear bases; corre
// en CI (que ya lo trae) o con POS_DB_TESTS=1 y DATABASE_URL local.
const enabled = Boolean(process.env.DATABASE_URL) && (process.env.CI === 'true' || process.env.POS_DB_TESTS === '1');
const script = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'db', 'shift-backfill-ci.mjs');

describe.skipIf(!enabled)('relleno de turnos históricos', () => {
  it('deja un turno cerrado por caja, responsable y jornada, con sus ventas y pagos', () => {
    execFileSync('node', [script], { stdio: 'inherit' });
  }, 180_000);
});
