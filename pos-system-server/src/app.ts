import { randomBytes } from 'node:crypto';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { toNodeHandler } from 'better-auth/node';
import { createActorResolver } from '@pos/core/actor';
import { IMAGE_UPLOADS_PER_HOUR, imageStorageFromEnv, maxUploadBytes, type ImageStorage } from '@pos/core/images';
import type { DestinationStream, Level } from 'pino';
import { pinoHttp, type Options } from 'pino-http';
import { env } from './config/env.js';
import { forwardClientIp } from './shared/infra/http/clientIp.js';
import { errorHandler } from './shared/infra/http/errorHandler.js';
import { hideUrlSecrets } from './shared/infra/http/logUrl.js';
import { sendProblem } from './shared/infra/http/problem.js';
import type { ReadinessCheck } from './health/health.route.js';
import { createDatabaseCheck } from './shared/infra/db/pg.js';
import { createApiAuth } from './auth/auth.js';
import type { AssistantAuthorizationOptions } from './assistant/authorization.js';
import { createConfirmationKeys, type ConfirmationKeys } from './assistant/confirmation-key.js';
import { createMcpEndpoint, type ASSISTANT_RATE_LIMIT } from './assistant/mcp.js';
import { createConnectPages } from './assistant/pages.js';
import { ASSISTANT_TOOLS } from './assistant/tools/index.js';
import type { AnyAssistantTool } from './assistant/tool.js';
import { docsPage } from './contract/docs.js';
import { buildOpenApi } from './contract/openapi.js';
import { createContractRouter } from './contract/route.js';
import { createV1Routes } from './contract/routes.js';

export interface AppDependencies {
  checkDatabase?: ReadinessCheck;
  /** Public origin of the web, which served the product images before the bucket. Defaults to WEB_URL. */
  webUrl?: string;
  /** The images' bucket. Defaults to the one of the S3_* variables; `null` without them (tests pass one in memory). */
  imageStorage?: ImageStorage | null;
  /** Largest image upload, in bytes. Defaults to MAX_IMAGE_UPLOAD_MB (5 MB). */
  maxImageUploadBytes?: number;
  /** Image uploads per hour and organization. Defaults to IMAGE_UPLOADS_PER_HOUR (60). */
  imageUploadsPerHour?: number;
  /** Where the request logs go. Defaults to stdout at LOG_LEVEL. */
  log?: { level: Level; stream: DestinationStream };
  /** Public origin of the API. Defaults to BETTER_AUTH_URL (tests pass the port they listen on). */
  apiUrl?: string;
  /** Transport of the assistants' metadata documents (CIMD); tests pass one that never leaves the process. */
  fetchClientMetadata?: AssistantAuthorizationOptions['fetchClientMetadata'];
  /** Request limits of /mcp. */
  assistantLimits?: typeof ASSISTANT_RATE_LIMIT;
  /** Tools of /mcp. Defaults to ASSISTANT_TOOLS (tests add one that writes). */
  assistantTools?: readonly AnyAssistantTool[];
  /** Confirmation keys of the assistant. Defaults to keys derived from BETTER_AUTH_SECRET. */
  confirmationKeys?: ConfirmationKeys;
}

/**
 * The secret the assistant's confirmation keys derive from (#334). Production
 * cannot start without BETTER_AUTH_SECRET (`assertAuthEnv`); elsewhere, without
 * it, a secret of this process: a key lives 10 minutes and a restart voids it.
 */
const confirmationSecret = () => env.BETTER_AUTH_SECRET ?? randomBytes(32).toString('hex');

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
  const apiUrl = deps.apiUrl ?? env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT}`;
  // The MCP server of the assistant (#332): its canonical URL is the resource tokens are bound to.
  const resource = new URL('/mcp', apiUrl).toString();
  const auth = createApiAuth({
    baseURL: apiUrl,
    resource,
    ...(deps.fetchClientMetadata ? { fetchClientMetadata: deps.fetchClientMetadata } : {}),
  });
  const actors = createActorResolver(auth);
  const app = express();

  // Some S3_* variables but not all is a broken deployment: it fails here, by name.
  const imageStorage = deps.imageStorage === undefined ? imageStorageFromEnv() : deps.imageStorage;
  const routes = createV1Routes({
    actors,
    auth,
    checkDatabase,
    webUrl: deps.webUrl ?? env.WEB_URL,
    apiUrl,
    imageStorage,
    maxImageUploadBytes: deps.maxImageUploadBytes ?? maxUploadBytes(),
    imageUploadsPerHour: deps.imageUploadsPerHour ?? IMAGE_UPLOADS_PER_HOUR,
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
    serializers: { req: hideUrlSecrets },
  };
  const httpLogger = pinoHttp(pinoOpts, deps.log?.stream);
  app.use(httpLogger);
  if (!imageStorage) {
    httpLogger.logger.warn(
      'Imágenes: faltan las variables S3_*. Subir y servir imágenes por la API responde 503 y los productos siguen apuntando sus imágenes a la web (WEB_URL)',
    );
  }

  // Better Auth has its own limits, so it sits above the API's. It does not cap
  // the body: it is read here as text and handed over untouched.
  app.all('/api/auth/*splat', express.text({ type: () => true, limit: BODY_LIMIT }), dropEmptyBody, toNodeHandler(auth));
  app.use('/api/auth', authBodyError);

  // The assistant's endpoint sits above the API's limit: it has its own, per IP
  // only for what arrives without a valid token, and per connection and
  // organization for the rest.
  app.all(
    '/mcp',
    createMcpEndpoint({
      auth,
      actors,
      resource,
      tools: deps.assistantTools ?? ASSISTANT_TOOLS,
      keys: deps.confirmationKeys ?? createConfirmationKeys(confirmationSecret()),
      ...(deps.assistantLimits ? { limits: deps.assistantLimits } : {}),
      onError: (error) => httpLogger.logger.error({ err: error }, 'mcp error'),
    }),
  );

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
  // The assistant (#332). Metadata of the protected resource and of the
  // authorization server (RFC 9728, RFC 8414), answered by Better Auth's
  // plugins. Behind the API's limit per IP.
  app.get(
    ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/*splat',
      '/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/*splat'],
    toNodeHandler(auth),
  );
  app.use(createConnectPages(auth));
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
