import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { toNodeHandler } from 'better-auth/node';
import { createAuth } from '@pos/core/auth';
import { SESSION_COOKIE_PREFIX } from '@pos/core/session-cookie';

const WEB_URL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

export const auth = createAuth({
  plugins: [],
  cookiePrefix: SESSION_COOKIE_PREFIX,
  webOrigins: [WEB_URL],
  trustedOrigins: [WEB_URL],
});

const server = createServer(toNodeHandler(auth));
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
server.unref();
process.env.API_INTERNAL_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
