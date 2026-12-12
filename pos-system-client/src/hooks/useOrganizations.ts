import { useMutation } from '@tanstack/react-query';
import { createOrganization } from '@/actions/organization';
import type { CreateOrganizationInput } from '@/actions/organization/organization.action';

export const useCreateOrganization = () => {
  return useMutation({
    mutationFn: async ({
      organizationData,
      businessType,
    }: {
      organizationData: CreateOrganizationInput;
      businessType?: 'liquor_store' | 'shoe_store' | null;
    }) => {
      const response = await createOrganization(organizationData, businessType);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onError: (error) => {
      console.error('Error creando la organización:', error.message);
    },
  });
};
