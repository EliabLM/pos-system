import { expoClient } from '@better-auth/expo/client';
import { ApiClientError, createApiClient, unwrap } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import { createAuthClient } from 'better-auth/client';

import { OFFLINE_MESSAGE, signInErrorMessage } from './sign-in-error';

/** The API signs its own cookie (pos-system-server/src/auth/auth.ts). */
const COOKIE_PREFIX = 'pos-api';
/** `scheme` of app.json: the origin the API trusts. */
const SCHEME = 'possystemapp';

export interface SessionOptions {
  /** Origin of the API, without `/api/v1`. */
  apiUrl: string;
  /** Where the session cookie is kept: expo-secure-store on the phone. */
  storage: Parameters<typeof expoClient>[0]['storage'];
  /** The API no longer accepts the session. */
  onExpired?: () => void;
}

/** The session of the app: everything that signs in, signs out or reads who is signed in. */
export function createSession({ apiUrl, storage, onExpired }: SessionOptions) {
  const auth = createAuthClient({
    baseURL: apiUrl,
    plugins: [
      expoClient({ scheme: SCHEME, cookiePrefix: COOKIE_PREFIX, storagePrefix: COOKIE_PREFIX, storage, disableCache: true }),
    ],
  });
  const api = createApiClient({ baseUrl: apiUrl, getCookie: () => auth.getCookie() });

  /** Deletes the session from the phone, even when the API cannot be reached. */
  async function signOut(): Promise<void> {
    // The Expo plugin empties the storage before sending the request.
    await auth.signOut().catch(() => undefined);
  }

  // Here, so that any call made through `api` sends the person back to sign in.
  api.use({
    async onResponse({ response }) {
      if (response.status !== 401) return;
      await signOut();
      onExpired?.();
    },
  });

  return {
    /** The API client of the session: a 401 from any call signs out. */
    api,
    signOut,

    /** The message to show when it could not sign in; `null` when it did. */
    async signIn(email: string, password: string): Promise<string | null> {
      try {
        const { error } = await auth.signIn.email({ email: email.trim().toLowerCase(), password });
        return error ? signInErrorMessage(error) : null;
      } catch {
        return OFFLINE_MESSAGE;
      }
    },

    /** Who is signed in; `null` when nobody is. */
    async loadMe(): Promise<Me | null> {
      if (!(await auth.getCookie())) return null;
      // Stores the new expiry of the session, which /me renews without telling.
      await auth.getSession().catch(() => undefined);
      try {
        return await unwrap(api.GET('/api/v1/me'));
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) return null;
        throw error;
      }
    },
  };
}
