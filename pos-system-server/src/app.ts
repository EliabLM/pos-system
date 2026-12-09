import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { toNodeHandler } from 'better-auth/node';
import { createActorResolver } from '@pos/core/actor';
import type { DestinationStream, Level } from 'pino';
import { pinoHttp, type Options } from 'pino-http';
import { env } from './config/env.js';
import { forwardClientIp } from './shared/infra/http/clientIp.js';
import { errorHandler } from './shared/infra/http/errorHandler.js';
import { sendProblem } from './shared/infra/http/problem.js';
import type { ReadinessCheck } from './health/health.route.js';
import { createDatabaseCheck } from './shared/infra/db/pg.js';
import { createApiAuth } from './auth/auth.js';
import { docsPage } from './contract/docs.js';
import { buildOpenApi } from './contract/openapi.js';
import { createContractRouter } from './contract/route.js';
import { createV1Routes } from './contract/routes.js';

export interface AppDependencies {
  checkDatabase?: ReadinessCheck;
  /** Public origin of the web, which serves the product images. Defaults to WEB_URL. */
  webUrl?: string;
  /** Where the request logs go. Defaults to stdout at LOG_LEVEL. */
  log?: { level: Level; stream: DestinationStream };
}

/** For every request body, /api/auth included. */
const BODY_LIMIT = '100kb';

/** `/api/auth` answers its errors like Better Auth does, not as a problem. */
const authBodyError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (typeof err !== 'object' || err === null || !('status' in err) || err.status !== 413) {
    next(err);
    return;
  }
  res.status(413).json({ message: 'La petición es demasiado grande' });
};

/** An empty body stays absent, as when Better Auth reads the request itself. */
const dropEmptyBody: RequestHandler = (req, _res, next) => {
  if (req.body === '') req.body = undefined;
  next();
};

// Separate app from server so supertest can import `app` without binding a port
// (goldberg 1.4 — server ≠ app).
export function createApp(deps: AppDependencies = {}) {
  const checkDatabase = deps.checkDatabase ?? createDatabaseCheck(env.DATABASE_URL);
  const auth = createApiAuth();
  const app = express();

  const routes = createV1Routes({
    actors: createActorResolver(auth),
    checkDatabase,
    webUrl: deps.webUrl ?? env.WEB_URL,
  });
  const contract = buildOpenApi(routes);

  app.disable('x-powered-by');
  // Only Traefik sits in front: the client IP is the last hop it added. Never
  // `true`, which would believe the whole header the client sends.
  app.set('trust proxy', 1);
  app.use(forwardClientIp);
  app.use(helmet());
  // No CORS headers on purpose: no browser origin consumes the API (the app is
  // native and the docs are same-origin).

  // pino-http attaches `req.log` and logs every request with a generated id.
  const pinoOpts: Options = {
    level: deps.log?.level ?? env.LOG_LEVEL,
    autoLogging: true,
    // Session cookies travel through this API: they never reach the logs.
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  };
  app.use(pinoHttp(pinoOpts, deps.log?.stream));

  // Better Auth has its own limits, so it sits above the API's. It does not cap
  // the body: it is read here as text and handed over untouched.
  app.all('/api/auth/*splat', express.text({ type: () => true, limit: BODY_LIMIT }), dropEmptyBody, toNodeHandler(auth));
  app.use('/api/auth', authBodyError);

  // Health and readiness answer even with the API's limit full.
  const unlimited = new Set(routes.filter((route) => route.unlimited).map((route) => `/api/v1${route.path}`));
  app.use(
    rateLimit({
      skip: (req) => unlimited.has(req.path),
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => sendProblem(res, 429, 'Espera un momento antes de volver a intentar'),
    }),
  );
  app.use(express.json({ limit: BODY_LIMIT }));

  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(contract);
  });
  app.get('/api/v1/docs', docsPage);
  app.use('/api/v1', createContractRouter(routes));

  app.use((_req, res) => sendProblem(res, 404, 'La ruta no existe'));

  // Error-handling middleware — must be last. Express 5 auto-catches async
  // rejections; this turns every error into RFC 9457.
  app.use(errorHandler);

  return app;
}
