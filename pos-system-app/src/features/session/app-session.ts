import { ApiClientError } from '@pos/api-client';
import { QueryClient, useQuery } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';

import { API_URL } from '@/config';
import { createSession } from './session';

const ME = ['me'];

export const queryClient = new QueryClient({
  defaultOptions: {
    // An answer of the API does not change by asking again; a dropped connection may.
    queries: { retry: (failures, error) => !(error instanceof ApiClientError) && failures < 1 },
  },
});

/** Leaves nothing of the account on screen: with `me` empty, only sign-in is reachable. */
function showSignedOut() {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME[0] });
  queryClient.setQueryData(ME, null);
}

const session = createSession({ apiUrl: API_URL, storage: SecureStore, onExpired: showSignedOut });

/** Every call to the API goes through here, so a 401 anywhere returns to sign-in. */
export const api = session.api;

/** `data` is `null` when nobody is signed in. */
export const useMe = () => useQuery({ queryKey: ME, queryFn: session.loadMe });

/**
 * The role already known, without asking for it. For what wraps the screens (the
 * tabs): asking again there after a failure would put the app back on loading,
 * unmount the tabs and mount them to ask once more, forever.
 */
export const useKnownRole = () => useQuery({ queryKey: ME, queryFn: session.loadMe, enabled: false }).data?.role;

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
