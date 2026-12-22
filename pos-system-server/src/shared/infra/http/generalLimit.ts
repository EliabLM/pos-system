import type { Request, RequestHandler, Response } from 'express';
import type { IncomingHttpHeaders } from 'node:http';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { sendProblem } from './problem.js';

export const PERSON_LIMIT = 1000;
export const ANONYMOUS_LIMIT = 300;

export interface GeneralLimitOptions {
  readSession: (headers: IncomingHttpHeaders) => Promise<{ userId: string } | null>;
  skip: (req: Request) => boolean;
  limit?: number;
  userLimit?: number;
  windowMs?: number;
}

export function createGeneralLimit(options: GeneralLimitOptions): RequestHandler {
  const windowMs = options.windowMs ?? 60 * 1000;
  const handler = (_req: Request, res: Response) => sendProblem(res, 429, 'Espera un momento antes de volver a intentar');
  const common = { skip: options.skip, windowMs, standardHeaders: true, legacyHeaders: false, handler } as const;
  const people = new WeakMap<Request, string | null>();

  const byPerson = rateLimit({
    ...common,
    limit: options.userLimit ?? PERSON_LIMIT,
    keyGenerator: (req) => `user:${people.get(req) ?? ''}`,
  });
  const byIp = rateLimit({
    ...common,
    limit: options.limit ?? ANONYMOUS_LIMIT,
    keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip ?? '')}`,
  });

  return async (req, res, next) => {
    if (options.skip(req)) return next();
    const session = await options.readSession(req.headers).catch(() => null);
    people.set(req, session?.userId ?? null);
    return (session ? byPerson : byIp)(req, res, next);
  };
}
