import type { Request, Response, NextFunction } from 'express';
import { ActorError } from '@pos/core/actor-error';
import { RULE_ERROR_STATUS, RuleError } from '@pos/core/errors';
import { ImageUploadError } from '@pos/core/images';
import { InvalidCursorError } from '@pos/core/pagination';
import { InsufficientStockError } from '@pos/core/stock';
import { DomainError, TooManyRequestsError, ValidationError } from '../../domain/errors.js';
import { isProblemStatus, sendProblem } from './problem.js';

const clientStatus = (err: unknown): number | undefined => {
  const status = typeof err === 'object' && err !== null && 'status' in err ? err.status : undefined;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
};

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof ActorError) {
    sendProblem(res, err.status, err.message);
    return;
  }
  if (err instanceof InvalidCursorError) {
    sendProblem(res, 422, 'Revisa los campos indicados', [{ field: 'cursor', message: err.message }]);
    return;
  }
  if (err instanceof InsufficientStockError) {
    sendProblem(res, RULE_ERROR_STATUS[err.kind], err.message, undefined, { shortages: err.shortages });
    return;
  }
  if (err instanceof ImageUploadError) {
    if (err.retryAfterSeconds !== undefined) res.set('retry-after', String(err.retryAfterSeconds));
    sendProblem(res, err.status, err.message);
    return;
  }
  if (err instanceof RuleError) {
    sendProblem(res, RULE_ERROR_STATUS[err.kind], err.message);
    return;
  }
  if (err instanceof DomainError) {
    if (err instanceof TooManyRequestsError) res.set('retry-after', String(err.retryAfterSeconds));
    sendProblem(res, err.statusCode, err.message, err instanceof ValidationError ? err.fields : undefined);
    return;
  }
  const status = clientStatus(err);
  if (status !== undefined) {
    sendProblem(res, isProblemStatus(status) ? status : 400, 'No se pudo leer la petición');
    return;
  }
  req.log?.error({ err }, 'unhandled error');
  sendProblem(res, 500, 'Ocurrió un error inesperado');
}
