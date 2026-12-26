import { ApiClientError } from '@pos/api-client';
import { QueryClient, useQuery } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';

import { API_URL } from '@/config';
import { createSession } from './session';

const ME = ['me'];

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (failures, error) => !(error instanceof ApiClientError) && failures < 1 },
  },
});

function showSignedOut() {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME[0] });
  queryClient.setQueryData(ME, null);
}

const session = createSession({ apiUrl: API_URL, storage: SecureStore, onExpired: showSignedOut });

export const api = session.api;

export const getCookie = session.getCookie;

export const reread = (queryKey: readonly unknown[]) =>
  queryClient.refetchQueries({ queryKey, type: 'active' }, { throwOnError: true });

export const useMe = () => useQuery({ queryKey: ME, queryFn: session.loadMe });

export const useKnownMe = () => useQuery({ queryKey: ME, queryFn: session.loadMe, enabled: false }).data;

export const useKnownRole = () => useKnownMe()?.role;

export function retryMe(): void {
  if (queryClient.getQueryData(ME) === undefined) void queryClient.refetchQueries({ queryKey: ME });
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const error = await session.signIn(email, password);
  if (!error) void queryClient.resetQueries({ queryKey: ME });
  return error;
}

export async function signOut(): Promise<void> {
  await queryClient.cancelQueries();
  await session.signOut();
  showSignedOut();
}
