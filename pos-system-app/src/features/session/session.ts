import { expoClient } from '@better-auth/expo/client';
import { ApiClientError, createApiClient, unwrap } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import { createAuthClient } from 'better-auth/client';

import { OFFLINE_MESSAGE, signInErrorMessage } from './sign-in-error';

const COOKIE_PREFIX = 'pos-api';
const SCHEME = 'possystemapp';

export interface SessionOptions {
  apiUrl: string;
  storage: Parameters<typeof expoClient>[0]['storage'];
  onExpired?: () => void;
}

export function createSession({ apiUrl, storage, onExpired }: SessionOptions) {
  const auth = createAuthClient({
    baseURL: apiUrl,
    plugins: [
      expoClient({ scheme: SCHEME, cookiePrefix: COOKIE_PREFIX, storagePrefix: COOKIE_PREFIX, storage, disableCache: true }),
    ],
  });
  const api = createApiClient({ baseUrl: apiUrl, getCookie: () => auth.getCookie() });

  async function signOut(): Promise<void> {
    await auth.signOut().catch(() => undefined);
  }

  api.use({
    async onResponse({ response }) {
      if (response.status !== 401) return;
      await signOut();
      onExpired?.();
    },
  });

  return {
    api,
    signOut,
    getCookie: () => auth.getCookie(),

    async signIn(email: string, password: string): Promise<string | null> {
      try {
        const { error } = await auth.signIn.email({ email: email.trim().toLowerCase(), password });
        return error ? signInErrorMessage(error) : null;
      } catch {
        return OFFLINE_MESSAGE;
      }
    },

    async loadMe(): Promise<Me | null> {
      if (!(await auth.getCookie())) return null;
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
