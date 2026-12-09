import { ApiClientError, newIdempotencyKey } from '@pos/api-client';
import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { useRef } from 'react';

/**
 * Whether the write may have been saved: the answer never arrived, or the server
 * failed (a 5xx) after it may have stored it. Retrying is the thing to offer.
 */
export const isOutcomeUnknown = (error: Error) => !(error instanceof ApiClientError) || error.status >= 500;

/**
 * A write of the API with its `Idempotency-Key` (ADR 0003). The key is created
 * when an attempt starts and kept while nobody knows whether the write was
 * saved (no connection, or a 5xx): retrying sends the same one, so it is never
 * saved twice. Once the API says (success or a rule that says no) the attempt is
 * over, and another input is always another attempt.
 */
export function useIdempotentMutation<Input, Data>(
  send: (input: Input, key: string) => Promise<Data>,
  options: Omit<UseMutationOptions<Data, Error, Input>, 'mutationFn'> = {},
) {
  const attempt = useRef<{ key: string; input: string } | null>(null);
  return useMutation<Data, Error, Input>({
    ...options,
    mutationFn: (input) => {
      const serialized = JSON.stringify(input);
      if (attempt.current?.input !== serialized) attempt.current = { key: newIdempotencyKey(), input: serialized };
      return send(input, attempt.current.key);
    },
    onSettled: (data, error, input, result, context) => {
      if (!error || !isOutcomeUnknown(error)) attempt.current = null;
      return options.onSettled?.(data, error, input, result, context);
    },
  });
}
