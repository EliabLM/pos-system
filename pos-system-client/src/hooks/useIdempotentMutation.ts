import { useRef } from 'react';
import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { IdempotencyKeys } from '@/lib/api/idempotency';

export function useIdempotentMutation<Input, Data>(
  send: (input: Input, idempotencyKey: string) => Promise<Data>,
  options: Omit<UseMutationOptions<Data, Error, Input>, 'mutationFn'> = {},
) {
  const keys = useRef(new IdempotencyKeys());
  return useMutation<Data, Error, Input>({
    ...options,
    mutationFn: (input) => send(input, keys.current.keyFor(input)),
    onSuccess: (...args) => {
      keys.current.settle();
      return options.onSuccess?.(...args);
    },
  });
}
