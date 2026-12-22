import { useMutation } from '@tanstack/react-query';
import type { CreateOrganizationRequest } from '@pos/dto-types';
import { callCatalogApi as call } from '@/lib/api/catalog';
import { api } from '@/lib/api/client';

export type CreateOrganizationInput = Omit<CreateOrganizationRequest, 'businessType' | 'nit'> & { nit: string | null };

export const useCreateOrganization = () => {
  return useMutation({
    mutationFn: async ({
      organizationData,
      businessType,
    }: {
      organizationData: CreateOrganizationInput;
      businessType: CreateOrganizationRequest['businessType'];
    }) =>
      call(
        api.POST('/api/v1/organizations', {
          body: { ...organizationData, nit: organizationData.nit ?? '', businessType },
        }),
      ),
    onError: (error) => {
      console.error('Error creando la organización:', error.message);
    },
  });
};
