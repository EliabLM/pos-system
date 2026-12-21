import { unwrap } from '@pos/api-client';
import type { Member } from '@pos/dto-types';
import { infiniteQueryOptions, keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api, useKnownRole } from '@/features/session/app-session';
import type { AuditTheme } from './format';

export const PAGE_SIZE = 30;

export const ASSISTANT = 'assistant';

export interface AuditFilters {
  theme: AuditTheme | null;
  who: string | null;
  from: string | null;
  to: string | null;
}

export const NO_FILTERS: AuditFilters = { theme: null, who: null, from: null, to: null };

export const countFilters = ({ theme, who, from, to }: AuditFilters): number =>
  [theme, who, from ?? to].filter(Boolean).length;

const auditQuery = ({ theme, who, from, to }: AuditFilters) =>
  infiniteQueryOptions({
    queryKey: ['audit', 'list', theme, who, from, to],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/audit-logs', {
          params: {
            query: {
              limit: PAGE_SIZE,
              ...(theme ? { theme } : {}),
              ...(who === ASSISTANT ? { channel: 'ASSISTANT' as const } : who ? { userId: who } : {}),
              ...(from ? { from } : {}),
              ...(to ? { to } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
  });

export const useAuditLogs = (filters: AuditFilters) =>
  useInfiniteQuery({
    ...auditQuery(filters),
    placeholderData: keepPreviousData,
    enabled: useKnownRole() === 'OWNER',
  });

export const useAuditLog = (id: string) =>
  useQuery({
    queryKey: ['audit', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/v1/audit-logs/{id}', { params: { path: { id } } })),
    enabled: useKnownRole() === 'OWNER',
  });

export async function allMembers(status?: 'deleted'): Promise<Member[]> {
  const members: Member[] = [];
  let cursor: string | null = null;
  do {
    const page: { data: Member[]; pageInfo: { nextCursor: string | null } } = await unwrap(
      api.GET('/api/v1/users', {
        params: { query: { limit: 100, ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) } },
      }),
    );
    members.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return members;
}

export const usePeople = () =>
  useQuery({
    queryKey: ['audit', 'people'],
    queryFn: async () => {
      const [current, removed] = await Promise.all([allMembers(), allMembers('deleted')]);
      return [...current, ...removed];
    },
  });
