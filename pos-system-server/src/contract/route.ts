import { Router, type Request } from 'express';
import type { z } from 'zod';
import type { ProblemStatus } from '../shared/infra/http/problem.js';

export type ResponseSpec =
  | { description: string; schema: z.ZodType }
  | { description: string; mediaType: string }
  | { description: string; empty: true };

type Responses = Record<number, ResponseSpec>;

type BodyOf<Spec> = Spec extends { schema: infer Schema extends z.ZodType }
  ? z.output<Schema>
  : Spec extends { mediaType: string }
    ? Buffer
    : undefined;

type Reply<R extends Responses> = {
  [Status in keyof R & number]: { status: Status; body: BodyOf<R[Status]>; headers?: Record<string, string> };
}[keyof R & number];

export interface UploadSpec {
  field: string;
  description: string;
}

export type HttpMethod = 'get' | 'post' | 'patch' | 'delete';

interface RouteBase {
  method: HttpMethod;
  path: `/${string}`;
  operationId: string;
  tag: string;
  summary: string;
  access: 'public' | 'session';
  unlimited?: boolean;
  paginated?: boolean;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodObject;
  bodyOptional?: boolean;
  upload?: UploadSpec;
  idempotent?: boolean;
  problems?: ProblemStatus[];
}

export interface ApiRoute extends RouteBase {
  responses: Responses;
  handle: (req: Request) => Promise<{ status: number; body: unknown; headers?: Record<string, string> }>;
}

export const defineRoute = <R extends Responses>(definition: RouteBase & { responses: R }) => ({
  handle: (handle: (req: Request) => Promise<Reply<R>>): ApiRoute => ({ ...definition, handle }),
});

export function createContractRouter(routes: readonly ApiRoute[]) {
  const router = Router();
  for (const route of routes) {
    router[route.method](route.path, async (req, res) => {
      if (route.access === 'session') res.set('cache-control', 'no-store');
      const { status, body, headers } = await route.handle(req);
      if (headers) res.set(headers);
      res.status(status);
      if (Buffer.isBuffer(body)) res.send(body);
      else if (body === undefined) res.end();
      else res.json(body);
    });
  }
  return router;
}
