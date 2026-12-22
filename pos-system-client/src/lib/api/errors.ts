import { ApiClientError } from '@pos/api-client';
import { GENERIC_ERROR_MESSAGE } from '@/constants';

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError && error.problem.detail) return error.problem.detail;
  return GENERIC_ERROR_MESSAGE;
}

export function saveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError && error.status < 500) {
    const detail = error.problem.detail?.trim();
    if (detail) return detail;
  }
  return fallback;
}
