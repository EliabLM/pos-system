import { nextCookies } from 'better-auth/next-js';
import { createAuth } from '@pos/core/auth';
import { createOwnSeller, ensureOwnSellers } from '@/actions/seller/own-seller';
import { auditSafely } from '@/lib/audit';

/**
 * Better Auth of the web (configuration in @pos/core). Server only: the browser
 * talks to it through /api/auth/* (src/app/api/auth/[...all]). Production does
 * not start without its env (see src/instrumentation.ts).
 */
export const auth = createAuth(
  { ensureOwnSellers, createOwnSeller, audit: auditSafely },
  // nextCookies lets server actions (logout) set and clear the session cookie.
  [nextCookies()]
);
