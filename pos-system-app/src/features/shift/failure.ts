import { ApiClientError } from '@pos/api-client';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';

export const failureOf = (error: Error) => (error instanceof ApiClientError ? error.message : OFFLINE_MESSAGE);
