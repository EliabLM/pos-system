import { useRef } from 'react';
import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { IdempotencyKeys } from '@/lib/api/idempotency';

type IdempotentMutationOptions<Input, Data> = Omit<UseMutationOptions<Data, Error, Input>, 'mutationFn'> & {
  keyOf?: (input: Input) => unknown;
};

export function useIdempotentMutation<Input, Data>(
  send: (input: Input, idempotencyKey: string) => Promise<Data>,
  { keyOf, ...options }: IdempotentMutationOptions<Input, Data> = {},
) {
  const keys = useRef(new IdempotencyKeys());
  const mutation = useMutation<Data, Error, Input>({
    ...options,
    mutationFn: (input) => send(input, keys.current.keyFor(keyOf ? keyOf(input) : input)),
    onSuccess: (...args) => {
      keys.current.settle();
      return options.onSuccess?.(...args);
    },
  });
  return {
    ...mutation,
    forget: () => {
      keys.current.settle();
      mutation.reset();
    },
  };
}
