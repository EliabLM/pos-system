import { ApiClientError, newIdempotencyKey } from '@pos/api-client';
import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { useRef } from 'react';

/**
 * A write of the API with its `Idempotency-Key` (ADR 0003). The key is created
 * when an attempt starts and kept while the API has not answered: retrying after
 * a dropped connection sends the same one, so the write is never saved twice.
 * Once the API answers (success or a rule that says no) the attempt is over, and
 * another input is always another attempt.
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
      if (!error || error instanceof ApiClientError) attempt.current = null;
      return options.onSettled?.(data, error, input, result, context);
    },
  });
}
