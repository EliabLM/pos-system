import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiClientError } from '@pos/api-client';
import { fetchEmailConfirmation, resendEmailConfirmation } from '@/lib/api/email-confirmation';
import { useStore } from '@/store';

const EMAIL_CONFIRMATION = ['email-confirmation'] as const;

export const useEmailConfirmation = () => {
  const user = useStore((state) => state.user);
  return useQuery({
    queryKey: [...EMAIL_CONFIRMATION, user?.organizationId, user?.id],
    queryFn: () => fetchEmailConfirmation(),
    enabled: user?.role === 'OWNER',
    staleTime: 0,
  });
};

export const useResendEmailConfirmation = (sentMessage: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resendEmailConfirmation,
    onSuccess: (result) => {
      if (result.kind === 'sent') {
        queryClient.setQueriesData({ queryKey: EMAIL_CONFIRMATION }, result.status);
        toast.success(sentMessage);
      }
    },
    onError: (error) => {
      if (error instanceof ApiClientError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: EMAIL_CONFIRMATION });
      }
    },
  });
};
