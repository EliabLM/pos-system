import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addSalePayment,
  updateSalePayment,
  deleteSalePayment,
} from '@/actions/sale-payment';
import { useStore } from '@/store';
import type { SalePaymentInput, UpdateSalePaymentInput } from '@/actions/sale/sale.schemas';

interface AddSalePaymentParams {
  saleId: string;
  paymentData: SalePaymentInput;
}

interface UpdateSalePaymentParams {
  paymentId: string;
  updateData: UpdateSalePaymentInput;
}

export const useAddSalePayment = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ saleId, paymentData }: AddSalePaymentParams) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      const response = await addSalePayment(saleId, paymentData);

      if (response.status !== 201) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['salePayments', variables.saleId],
      });

      queryClient.invalidateQueries({
        queryKey: ['sale', variables.saleId],
      });

      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      queryClient.invalidateQueries({
        queryKey: ['salesMetrics'],
      });

      queryClient.invalidateQueries({
        queryKey: ['paymentsMetrics'],
      });
    },
    onError: (error) => {
      console.error('Error agregando pago a la venta:', error);
    },
  });
};

export const useUpdateSalePayment = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ paymentId, updateData }: UpdateSalePaymentParams) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      const response = await updateSalePayment(paymentId, updateData);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: (data) => {
      if (data?.saleId) {
        queryClient.invalidateQueries({
          queryKey: ['salePayments', data.saleId],
        });

        queryClient.invalidateQueries({
          queryKey: ['sale', data.saleId],
        });
      }

      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      queryClient.invalidateQueries({
        queryKey: ['salesMetrics'],
      });

      queryClient.invalidateQueries({
        queryKey: ['paymentsMetrics'],
      });
    },
    onError: (error) => {
      console.error('Error actualizando pago de venta:', error);
    },
  });
};

export const useDeleteSalePayment = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ paymentId }: { paymentId: string }) => {
      if (!user?.id) {
        throw new Error('Usuario no autenticado');
      }

      const response = await deleteSalePayment(paymentId);

      if (response.status !== 200) {
        throw new Error(response.message);
      }

      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['salePayments'],
      });

      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      queryClient.invalidateQueries({
        queryKey: ['sale'],
      });

      queryClient.invalidateQueries({
        queryKey: ['salesMetrics'],
      });

      queryClient.invalidateQueries({
        queryKey: ['paymentsMetrics'],
      });
    },
    onError: (error) => {
      console.error('Error eliminando pago de venta:', error);
    },
  });
};
