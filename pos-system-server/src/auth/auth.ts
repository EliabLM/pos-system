import { expo } from '@better-auth/expo';
import { createAuth } from '@pos/core/auth';
import {
  ASSISTANT_DISABLED_PATHS,
  assistantAuthorizationPlugins,
  type AssistantAuthorizationOptions,
} from '../assistant/authorization.js';

export const API_COOKIE_PREFIX = 'pos-api';

export const APP_SCHEME = 'possystemapp://';

export interface ApiAuthOptions extends AssistantAuthorizationOptions {
  baseURL: string;
}

export const createApiAuth = ({ baseURL, ...assistant }: ApiAuthOptions) =>
  createAuth({
    channel: 'APP',
    plugins: [expo(), ...assistantAuthorizationPlugins(assistant)],
    cookiePrefix: API_COOKIE_PREFIX,
    trustedOrigins: [APP_SCHEME],
    baseURL,
    disabledPaths: ASSISTANT_DISABLED_PATHS,
  });

export type ApiAuth = ReturnType<typeof createApiAuth>;
