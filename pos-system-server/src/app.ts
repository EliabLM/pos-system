import { randomBytes } from 'node:crypto';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { createActorResolver } from '@pos/core/actor';
import { IMAGE_UPLOADS_PER_HOUR, maxUploadBytes, type ImageStorage } from '@pos/core/images';
import { apiImageStorageFromEnv } from './images/storage-from-env.js';
import type { DestinationStream, Level } from 'pino';
import { pinoHttp, type Options } from 'pino-http';
import { env } from './config/env.js';
import { createGeneralLimit } from './shared/infra/http/generalLimit.js';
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
import type { EmailSender } from './notices/email-sender.js';
import { EMAIL_EVENTS_PATH } from './notices/email-events.route.js';
import { emailSenderFromEnv } from './notices/resend.js';

export interface AppDependencies {
  checkDatabase?: ReadinessCheck;
  webUrl?: string;
  imageStorage?: ImageStorage | null;
  maxImageUploadBytes?: number;
  imageUploadsPerHour?: number;
  log?: { level: Level; stream: DestinationStream };
  apiUrl?: string;
  fetchClientMetadata?: AssistantAuthorizationOptions['fetchClientMetadata'];
  assistantLimits?: typeof ASSISTANT_RATE_LIMIT;
  assistantTools?: readonly AnyAssistantTool[];
  confirmationKeys?: ConfirmationKeys;
  emailSender?: EmailSender | null;
  emailConfirmationsPerHour?: number;
  emailDailyLimit?: number;
  emailWebhookSecret?: string | null;
}

const confirmationSecret = () => env.BETTER_AUTH_SECRET ?? randomBytes(32).toString('hex');

const BODY_LIMIT = '100kb';

const authBodyError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (typeof err !== 'object' || err === null || !('status' in err) || err.status !== 413) {
    next(err);
    return;
  }
  res.status(413).json({ message: 'La petición es demasiado grande' });
};

const dropEmptyBody: RequestHandler = (req, _res, next) => {
  if (req.body === '') req.body = undefined;
  next();
};

export function createApp(deps: AppDependencies = {}) {
  const checkDatabase = deps.checkDatabase ?? createDatabaseCheck(env.DATABASE_URL);
  const apiUrl = deps.apiUrl ?? env.BETTER_AUTH_URL ?? `http://localhost:${env.PORT}`;
  const resource = new URL('/mcp', apiUrl).toString();
  const webUrl = deps.webUrl ?? env.WEB_URL;
  const auth = createApiAuth({
    baseURL: apiUrl,
    webUrl,
    resource,
    ...(deps.fetchClientMetadata ? { fetchClientMetadata: deps.fetchClientMetadata } : {}),
  });
  const actors = createActorResolver(auth);
  const app = express();

  const imageStorage = deps.imageStorage === undefined ? apiImageStorageFromEnv() : deps.imageStorage;
  const routes = createV1Routes({
    actors,
    auth,
    checkDatabase,
    webUrl,
    apiUrl,
    imageStorage,
    maxImageUploadBytes: deps.maxImageUploadBytes ?? maxUploadBytes(),
    imageUploadsPerHour: deps.imageUploadsPerHour ?? IMAGE_UPLOADS_PER_HOUR,
    emailSender: deps.emailSender === undefined ? emailSenderFromEnv(env) : deps.emailSender,
    ...(deps.emailConfirmationsPerHour ? { emailConfirmationsPerHour: deps.emailConfirmationsPerHour } : {}),
    emailDailyLimit: deps.emailDailyLimit ?? env.EMAIL_DAILY_LIMIT,
    emailWebhookSecret: deps.emailWebhookSecret === undefined ? env.RESEND_WEBHOOK_SECRET?.trim() || null : deps.emailWebhookSecret,
  });
  const contract = buildOpenApi(routes);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(forwardClientIp);
  app.use(helmet());

  const pinoOpts: Options = {
    level: deps.log?.level ?? env.LOG_LEVEL,
    autoLogging: true,
    redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers.referer', 'req.headers["svix-signature"]', 'res.headers["set-cookie"]'],
    serializers: { req: hideUrlSecrets },
  };
  const httpLogger = pinoHttp(pinoOpts, deps.log?.stream);
  app.use(httpLogger);
  if (!imageStorage) {
    httpLogger.logger.warn(
      'Imágenes: faltan las variables S3_*. Subir y servir imágenes por la API responde 503 y los productos siguen apuntando sus imágenes a la web (WEB_URL)',
    );
  }

  app.all('/api/auth/*splat', express.text({ type: () => true, limit: BODY_LIMIT }), dropEmptyBody, toNodeHandler(auth));
  app.use('/api/auth', authBodyError);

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

  const unlimited = new Set(routes.filter((route) => route.unlimited).map((route) => `/api/v1${route.path}`));
  app.use(
    createGeneralLimit({
      skip: (req) => unlimited.has(req.path),
      readSession: async (headers) => {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) });
        return session ? { userId: session.user.id } : null;
      },
    }),
  );
  app.get(
    ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/*splat',
      '/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/*splat'],
    toNodeHandler(auth),
  );
  app.use(createConnectPages(auth));
  app.use(`/api/v1${EMAIL_EVENTS_PATH}`, express.raw({ type: () => true, limit: BODY_LIMIT }));
  app.use(express.json({ limit: BODY_LIMIT }));

  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(contract);
  });
  app.get('/api/v1/docs', docsPage);
  app.use('/api/v1', createContractRouter(routes));

  app.use((_req, res) => sendProblem(res, 404, 'La ruta no existe'));

  app.use(errorHandler);

  return app;
}
