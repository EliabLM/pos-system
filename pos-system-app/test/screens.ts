import type { fakeApi } from './stubs/fake-api';

/** The fake API that answers the app's requests from now on. */
export function serveWith(api: ReturnType<typeof fakeApi>): void {
  (globalThis as unknown as { fakeFetch?: typeof fetch }).fakeFetch = api.fetch;
}
