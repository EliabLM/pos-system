import type { Request, RequestHandler } from 'express';
import type { IncomingHttpHeaders } from 'node:http';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { sendProblem } from './problem.js';

export interface GeneralLimitOptions {
  readSession: (headers: IncomingHttpHeaders) => Promise<{ userId: string } | null>;
  skip: (req: Request) => boolean;
  limit?: number;
  windowMs?: number;
}

export function createGeneralLimit(options: GeneralLimitOptions): RequestHandler {
  const keyOf = async (req: Request): Promise<string> => {
    const session = await options.readSession(req.headers).catch(() => null);
    if (session) return `user:${session.userId}`;
    return `ip:${ipKeyGenerator(req.ip ?? '')}`;
  };

  return rateLimit({
    skip: options.skip,
    windowMs: options.windowMs ?? 60 * 1000,
    limit: options.limit ?? 300,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyOf,
    handler: (_req, res) => sendProblem(res, 429, 'Espera un momento antes de volver a intentar'),
  });
}
