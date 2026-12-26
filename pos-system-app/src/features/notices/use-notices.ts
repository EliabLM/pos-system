import { ApiClientError, unwrap } from '@pos/api-client';
import type { EmailConfirmation, NoticePreferences, Problem } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';

const ROOT = ['notices'] as const;
const PREFERENCES = [...ROOT, 'preferences'] as const;

export const bogotaTime = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

export class ResendRefused extends ApiClientError {
  constructor(
    problem: Problem,
    readonly retryAt: number | null,
  ) {
    super(problem);
  }
}

const isProblem = (body: unknown): body is Problem =>
  typeof body === 'object' && body !== null && 'status' in body && 'detail' in body;

export const useNoticePreferences = (enabled: boolean) =>
  useQuery({
    queryKey: PREFERENCES,
    enabled,
    staleTime: 0,
    queryFn: () => unwrap(api.GET('/api/v1/me/notice-preferences')),
  });

export const useEmailConfirmation = (enabled: boolean) =>
  useQuery({
    queryKey: [...ROOT, 'confirmation'],
    enabled,
    staleTime: 0,
    queryFn: () => unwrap(api.GET('/api/v1/me/email-confirmation')),
  });

export const useSetDueNotice = () =>
  useMutation({
    mutationFn: (dueNoticeEnabled: boolean) =>
      unwrap(api.PATCH('/api/v1/me/notice-preferences', { body: { dueNoticeEnabled } })),
    onSuccess: (preferences: NoticePreferences) => queryClient.setQueryData(PREFERENCES, preferences),
  });

async function resendConfirmation(): Promise<EmailConfirmation> {
  const { data, error, response } = await api.POST('/api/v1/me/email-confirmation');
  if (response.ok) return data as EmailConfirmation;
  const seconds = Number(response.headers.get('retry-after'));
  const retryAt = response.status === 429 && seconds > 0 ? Date.now() + seconds * 1000 : null;
  const detail = isProblem(error) ? error.detail : 'No se pudo completar la petición';
  const problem = isProblem(error) ? error : { type: 'about:blank', title: detail, status: response.status, detail };
  throw new ResendRefused(problem, retryAt);
}

export const useResendConfirmation = () =>
  useMutation({
    mutationFn: resendConfirmation,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...ROOT, 'confirmation'] }),
  });

export function refreshNotices(): void {
  void queryClient.invalidateQueries({ queryKey: ROOT });
}
