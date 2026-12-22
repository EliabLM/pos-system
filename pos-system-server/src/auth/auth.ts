import { expo } from '@better-auth/expo';
import { createAuth } from '@pos/core/auth';
import { SESSION_COOKIE_PREFIX } from '@pos/core/session-cookie';
import {
  ASSISTANT_DISABLED_PATHS,
  assistantAuthorizationPlugins,
  type AssistantAuthorizationOptions,
} from '../assistant/authorization.js';

export const API_COOKIE_PREFIX = SESSION_COOKIE_PREFIX;

export const APP_SCHEME = 'possystemapp://';

export interface ApiAuthOptions extends AssistantAuthorizationOptions {
  baseURL: string;
  webUrl?: string | undefined;
}

export const createApiAuth = ({ baseURL, webUrl, ...assistant }: ApiAuthOptions) => {
  const webOrigins = webUrl ? [new URL(webUrl).origin] : [];
  return createAuth({
    webOrigins,
    plugins: [expo(), ...assistantAuthorizationPlugins(assistant)],
    cookiePrefix: API_COOKIE_PREFIX,
    trustedOrigins: [APP_SCHEME, ...webOrigins],
    baseURL,
    disabledPaths: ASSISTANT_DISABLED_PATHS,
  });
};

export type ApiAuth = ReturnType<typeof createApiAuth>;
