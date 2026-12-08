import { expo } from '@better-auth/expo';
import { createAuth } from '@pos/core/auth';

/**
 * The cookie of the API has its own name, so the web's cookie means nothing here
 * and `/api/v1` only accepts a session opened through this API. Both share the
 * database and the secret: a session deleted from the web stops working here.
 * The mobile app sets the same prefix in `expoClient()`.
 */
export const API_COOKIE_PREFIX = 'pos-api';

/** `scheme` of pos-system-app/app.json. */
export const APP_SCHEME = 'possystemapp://';

export const createApiAuth = () =>
  createAuth({ plugins: [expo()], cookiePrefix: API_COOKIE_PREFIX, trustedOrigins: [APP_SCHEME] });
