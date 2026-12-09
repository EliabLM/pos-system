import { ApiClientError } from '@pos/api-client';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';

/** An answer of the API says why; anything else is the connection. */
export const failureOf = (error: Error) => (error instanceof ApiClientError ? error.message : OFFLINE_MESSAGE);
