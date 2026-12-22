import { ApiClientError, unwrap } from '@pos/api-client';
import { apiErrorMessage } from './errors';

export async function callApi<Data>(request: Promise<{ data?: Data; error?: unknown; response: Response }>) {
  try {
    return await unwrap(request);
  } catch (error) {
    throw error instanceof ApiClientError ? error : new Error(apiErrorMessage(error));
  }
}
