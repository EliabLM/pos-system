import { ApiClientError } from '@pos/api-client';
import { GENERIC_ERROR_MESSAGE } from '@/constants';

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError && error.problem.detail) return error.problem.detail;
  return GENERIC_ERROR_MESSAGE;
}

export function saveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    return error.problem.detail?.trim() || fallback;
  }
  if (error instanceof Error && error.constructor === Error) return error.message.trim() || fallback;
  return fallback;
}
