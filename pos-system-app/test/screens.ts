import type { fakeApi } from './stubs/fake-api';

export function serveWith(api: ReturnType<typeof fakeApi>): void {
  (globalThis as unknown as { fakeFetch?: typeof fetch }).fakeFetch = api.fetch;
}
