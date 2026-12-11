import { nextCookies } from 'better-auth/next-js';
import { createAuth } from '@pos/core/auth';

/**
 * Better Auth of the web (configuration in @pos/core). Server only: the browser
 * talks to it through /api/auth/* (src/app/api/auth/[...all]). Production does
 * not start without its env (see src/instrumentation.ts).
 */
export const auth = createAuth({
  channel: 'WEB',
  // nextCookies lets server actions (logout) set and clear the session cookie.
  plugins: [nextCookies()],
});
