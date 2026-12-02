import { Router } from 'express';

/** `SELECT 1` against Postgres: resolves when the database answers. */
export type ReadinessCheck = () => Promise<void>;

export function createHealthRouter(checkDatabase: ReadinessCheck) {
  const router = Router();

  // Liveness: the process answers. No database, no dependencies.
  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Readiness: 200 only when the database answers. 503 otherwise (no driver
  // details in the body: they carry host/port/credential hints).
  router.get('/ready', async (_req, res) => {
    try {
      await checkDatabase();
      res.status(200).json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  return router;
}
