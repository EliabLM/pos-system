import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addSalePayment,
  updateSalePayment,
  deleteSalePayment,
} from '@/actions/sale-payment';
import { useStore } from '@/store';
import type { SalePaymentInput, UpdateSalePaymentInput } from '@/actions/sale/sale.schemas';

// Tipos para los parámetros de sale payments
interface AddSalePaymentParams {
  saleId: string;
  paymentData: SalePaymentInput;
}

interface UpdateSalePaymentParams {
  paymentId: string;
  updateData: UpdateSalePaymentInput;
}

// Hook para agregar pago a una venta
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
      // Invalidar pagos de la venta específica
      queryClient.invalidateQueries({
        queryKey: ['salePayments', variables.saleId],
      });

      // Invalidar la venta para actualizar su estado
      queryClient.invalidateQueries({
        queryKey: ['sale', variables.saleId],
      });

      // Invalidar lista de ventas para reflejar cambios de estado
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      // Invalidar métricas de ventas y pagos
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

// Hook para actualizar un pago de venta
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
      // Invalidar pagos de la venta específica
      if (data?.saleId) {
        queryClient.invalidateQueries({
          queryKey: ['salePayments', data.saleId],
        });

        // Invalidar la venta para actualizar su estado
        queryClient.invalidateQueries({
          queryKey: ['sale', data.saleId],
        });
      }

      // Invalidar lista de ventas
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      // Invalidar métricas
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

// Hook para eliminar un pago de venta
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
      // Necesitamos obtener el saleId del pago eliminado para invalidar las queries correctas
      // Como no lo tenemos directamente, invalidamos todas las queries de pagos
      queryClient.invalidateQueries({
        queryKey: ['salePayments'],
      });

      // Invalidar todas las ventas para actualizar sus estados
      queryClient.invalidateQueries({
        queryKey: ['sales', user?.organizationId],
      });

      // Invalidar ventas individuales
      queryClient.invalidateQueries({
        queryKey: ['sale'],
      });

      // Invalidar métricas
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
