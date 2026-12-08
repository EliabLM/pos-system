import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { toNodeHandler } from 'better-auth/node';
import { createActorResolver } from '@pos/core/actor';
import type { DestinationStream, Level } from 'pino';
import { pinoHttp, type Options } from 'pino-http';
import { env } from './config/env.js';
import { errorHandler } from './shared/infra/http/errorHandler.js';
import { sendProblem } from './shared/infra/http/problem.js';
import { createHealthRouter, type ReadinessCheck } from './health/health.route.js';
import { createDatabaseCheck } from './shared/infra/db/pg.js';
import { createApiAuth } from './auth/auth.js';
import { createMeRouter } from './me/me.route.js';

export interface AppDependencies {
  checkDatabase?: ReadinessCheck;
  /** Where the request logs go. Defaults to stdout at LOG_LEVEL. */
  log?: { level: Level; stream: DestinationStream };
}

// Separate app from server so supertest can import `app` without binding a port
// (goldberg 1.4 — server ≠ app).
export function createApp(deps: AppDependencies = {}) {
  const checkDatabase = deps.checkDatabase ?? createDatabaseCheck(env.DATABASE_URL);
  const auth = createApiAuth();
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => sendProblem(res, 429, 'Espera un momento antes de volver a intentar'),
    }),
  );
  // pino-http attaches `req.log` and logs every request with a generated id.
  const pinoOpts: Options = {
    level: deps.log?.level ?? env.LOG_LEVEL,
    autoLogging: true,
    // Session cookies travel through this API: they never reach the logs.
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  };
  app.use(pinoHttp(pinoOpts, deps.log?.stream));

  // Better Auth reads the raw body: it must stay above the JSON parser.
  app.all('/api/auth/*splat', toNodeHandler(auth));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/v1', createHealthRouter(checkDatabase));
  app.use('/api/v1', createMeRouter(createActorResolver(auth)));

  app.use((_req, res) => sendProblem(res, 404, 'La ruta no existe'));

  // Error-handling middleware — must be last. Express 5 auto-catches async
  // rejections; this turns every error into RFC 9457.
  app.use(errorHandler);

  return app;
}
