import { createRequire } from 'node:module';

export const request = { headers: new Headers() };

const nextHeaders = createRequire(import.meta.url)('next/headers') as { headers: () => Promise<Headers> };
nextHeaders.headers = async () => request.headers;
