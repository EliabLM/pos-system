import type { Response } from 'express';
import type { InvalidField } from '../../domain/errors.js';

/** RFC 9457: the only error format of the API (`/api/auth` keeps Better Auth's). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: InvalidField[];
}

const KINDS = {
  400: ['bad-request', 'Petición inválida'],
  401: ['unauthenticated', 'No autenticado'],
  403: ['forbidden', 'Acción no autorizada'],
  404: ['not-found', 'No encontrado'],
  409: ['conflict', 'Conflicto'],
  413: ['payload-too-large', 'Petición demasiado grande'],
  422: ['validation', 'Datos inválidos'],
  429: ['rate-limited', 'Demasiadas peticiones'],
  500: ['internal', 'Error interno'],
} as const;

export type ProblemStatus = keyof typeof KINDS;

export const isProblemStatus = (status: number): status is ProblemStatus => status in KINDS;

export function sendProblem(res: Response, status: ProblemStatus, detail: string, errors?: InvalidField[]): void {
  const [slug, title] = KINDS[status];
  const problem: Problem = {
    type: `urn:pos-agil:problem:${slug}`,
    title,
    status,
    detail,
    ...(errors ? { errors } : {}),
  };
  res.status(status).type('application/problem+json').send(JSON.stringify(problem));
}
