import { ApiClientError, newIdempotencyKey } from '@pos/api-client';
import { useMutation, type MutateOptions, type UseMutationOptions } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

export const isOutcomeUnknown = (error: Error) => !(error instanceof ApiClientError) || error.status >= 500;

const REFUSED_WITHOUT_CHECKING_KEY = [401, 403, 429];

export const leavesDoubtOpen = (error: Error) =>
  error instanceof ApiClientError && REFUSED_WITHOUT_CHECKING_KEY.includes(error.status);

export function useIdempotentMutation<Input, Data>(
  send: (input: Input, key: string) => Promise<Data>,
  options: Omit<UseMutationOptions<Data, Error, Input>, 'mutationFn'> = {},
) {
  const attempt = useRef<{ key: string; input: string; inDoubt: boolean } | null>(null);
  const [inDoubt, setInDoubt] = useState(false);
  const sent = useRef<MutateOptions<Data, Error, Input> | undefined>(undefined);

  function settle(doubt: boolean) {
    attempt.current = doubt && attempt.current ? { ...attempt.current, inDoubt: true } : null;
    setInDoubt(doubt);
  }

  const mutation = useMutation<Data, Error, Input>({
    ...options,
    mutationFn: (input) => {
      const serialized = JSON.stringify(input);
      if (attempt.current?.input !== serialized) {
        attempt.current = { key: newIdempotencyKey(), input: serialized, inDoubt: false };
      }
      return send(input, attempt.current.key);
    },
    onSettled: (data, error, input, result, context) => {
      settle(error !== null && (isOutcomeUnknown(error) || (attempt.current?.inDoubt === true && leavesDoubtOpen(error))));
      return options.onSettled?.(data, error, input, result, context);
    },
  });

  const mutateNow = mutation.mutate;
  const mutate = useCallback(
    (input: Input, sendOptions?: MutateOptions<Data, Error, Input>) => {
      sent.current = sendOptions;
      mutateNow(input, sendOptions);
    },
    [mutateNow],
  );

  return {
    ...mutation,
    mutate,
    inDoubt,
    locked: mutation.isPending || inDoubt,
    retry: (retryOptions?: MutateOptions<Data, Error, Input>) => {
      if (mutation.variables !== undefined) mutation.mutate(mutation.variables, retryOptions ?? sent.current);
    },
    forget: () => {
      settle(false);
      mutation.reset();
    },
  };
}
