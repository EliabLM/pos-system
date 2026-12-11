import { expo } from '@better-auth/expo';
import { createAuth } from '@pos/core/auth';
import {
  ASSISTANT_DISABLED_PATHS,
  assistantAuthorizationPlugins,
  type AssistantAuthorizationOptions,
} from '../assistant/authorization.js';

/**
 * The cookie of the API has its own name, so the web's cookie means nothing here
 * and `/api/v1` only accepts a session opened through this API. Both share the
 * database and the secret: a session deleted from the web stops working here.
 * The mobile app sets the same prefix in `expoClient()`.
 */
export const API_COOKIE_PREFIX = 'pos-api';

/** `scheme` of pos-system-app/app.json. */
export const APP_SCHEME = 'possystemapp://';

export interface ApiAuthOptions extends AssistantAuthorizationOptions {
  /** Public origin of the API (BETTER_AUTH_URL). */
  baseURL: string;
}

/**
 * Better Auth of the API: the sessions of the app (`expo`) and the OAuth
 * authorization server of the assistant (#332).
 */
export const createApiAuth = ({ baseURL, ...assistant }: ApiAuthOptions) =>
  createAuth({
    // Only the app opens sessions here: the web has its own entry until it moves to the API.
    channel: 'APP',
    plugins: [expo(), ...assistantAuthorizationPlugins(assistant)],
    cookiePrefix: API_COOKIE_PREFIX,
    trustedOrigins: [APP_SCHEME],
    baseURL,
    disabledPaths: ASSISTANT_DISABLED_PATHS,
  });

export type ApiAuth = ReturnType<typeof createApiAuth>;
