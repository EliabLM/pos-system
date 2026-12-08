import { createRequire } from 'node:module';

/**
 * Database tests run the server actions without a Next request, so
 * `next/headers` returns `request.headers`. Import this file BEFORE the actions:
 * an ES module reads the exports of `next/headers` once, when it first loads it.
 */
export const request = { headers: new Headers() };

const nextHeaders = createRequire(import.meta.url)('next/headers') as { headers: () => Promise<Headers> };
nextHeaders.headers = async () => request.headers;
