import { ApiClientError, newIdempotencyKey } from '@pos/api-client';
import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { useRef } from 'react';

export const isOutcomeUnknown = (error: Error) => !(error instanceof ApiClientError) || error.status >= 500;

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
