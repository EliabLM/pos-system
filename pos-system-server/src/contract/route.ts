import { Router, type Request } from 'express';
import type { z } from 'zod';
import type { ProblemStatus } from '../shared/infra/http/problem.js';

export interface ResponseSpec {
  description: string;
  /** Must be registered with `component()`. */
  schema: z.ZodType;
}

type Responses = Record<number, ResponseSpec>;

/** Only a status and body the route declares. */
type Reply<R extends Responses> = {
  [Status in keyof R & number]: { status: Status; body: z.output<R[Status]['schema']> };
}[keyof R & number];

export type HttpMethod = 'get' | 'post' | 'patch' | 'delete';

interface RouteBase {
  method: HttpMethod;
  /** Relative to `/api/v1`. */
  path: `/${string}`;
  operationId: string;
  tag: string;
  summary: string;
  /** `session`: needs the session cookie of the API, and is never cached. */
  access: 'public' | 'session';
  /** Outside the API's rate limit: the probes must answer while it is full. */
  unlimited?: boolean;
  /** Takes `cursor` and `limit`; read them with `validate(pageQuerySchema, req.query)`. */
  paginated?: boolean;
  /** Its path parameters (`:name` in `path`), each one documented; read them with `validate()`. */
  params?: z.ZodObject;
  /** Its own query parameters, each one documented; read them with `validate()`. */
  query?: z.ZodObject;
  /** Its JSON body, registered with `component()`; read it with `validate()`. */
  body?: z.ZodObject;
  /** Takes an `Idempotency-Key` header (ADR 0003); read it with `idempotencyKeyOf()` and run the write with `runIdempotent()`. */
  idempotent?: boolean;
  /** Problems its rules answer besides the ones the contract adds by itself (such as 404 or 409). */
  problems?: ProblemStatus[];
}

export interface ApiRoute extends RouteBase {
  /** Success and non-problem responses. The problem responses are added by the contract. */
  responses: Responses;
  handle: (req: Request) => Promise<{ status: number; body: unknown }>;
}

/**
 * An endpoint of `/api/v1`: Express and the OpenAPI contract are both built from
 * it, so they cannot disagree. Two steps so the handler is typed by `responses`.
 */
export const defineRoute = <R extends Responses>(definition: RouteBase & { responses: R }) => ({
  handle: (handle: (req: Request) => Promise<Reply<R>>): ApiRoute => ({ ...definition, handle }),
});

export function createContractRouter(routes: readonly ApiRoute[]) {
  const router = Router();
  for (const route of routes) {
    router[route.method](route.path, async (req, res) => {
      if (route.access === 'session') res.set('cache-control', 'no-store');
      // No await before `handle`: the tenant its actor opens must reach its queries (#26).
      const { status, body } = await route.handle(req);
      res.status(status).json(body);
    });
  }
  return router;
}
