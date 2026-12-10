import type { Response } from 'express';
import type { StockShortage } from '@pos/core/stock';
import type { InvalidField } from '../../domain/errors.js';

/** RFC 9457: the only error format of the API (`/api/auth` keeps Better Auth's). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: InvalidField[] | undefined;
  /** What is missing per product, in the 409 of a sale without enough stock. */
  shortages?: StockShortage[] | undefined;
}

const KINDS = {
  400: 'bad-request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  413: 'payload-too-large',
  422: 'validation',
  429: 'rate-limited',
  500: 'internal',
} as const;

export const PROBLEM_TITLES = {
  400: 'Petición inválida',
  401: 'No autenticado',
  403: 'Acción no autorizada',
  404: 'No encontrado',
  409: 'Conflicto',
  413: 'Petición demasiado grande',
  422: 'Datos inválidos',
  429: 'Demasiadas peticiones',
  500: 'Error interno',
} as const satisfies Record<keyof typeof KINDS, string>;

export type ProblemStatus = keyof typeof KINDS;

export const isProblemStatus = (status: number): status is ProblemStatus => status in KINDS;

export function sendProblem(
  res: Response,
  status: ProblemStatus,
  detail: string,
  errors?: InvalidField[],
  extensions: Pick<Problem, 'shortages'> = {},
): void {
  const problem: Problem = {
    type: `urn:pos-agil:problem:${KINDS[status]}`,
    title: PROBLEM_TITLES[status],
    status,
    detail,
    ...(errors ? { errors } : {}),
    ...extensions,
  };
  res.status(status).type('application/problem+json').send(JSON.stringify(problem));
}
