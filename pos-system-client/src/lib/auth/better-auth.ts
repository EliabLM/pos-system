import { nextCookies } from 'better-auth/next-js';
import { createAuth } from '@pos/core/auth';

export const auth = createAuth({
  channel: 'WEB',
  plugins: [nextCookies()],
});
