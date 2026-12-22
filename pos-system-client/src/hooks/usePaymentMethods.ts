import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PaymentMethodRequest, UpdatePaymentMethodRequest } from '@pos/dto-types'
import { api } from '@/lib/api/client'
import { CATALOG_PAGE_SIZE, callCatalogApi as call, fetchAllPages, toStatusQuery } from '@/lib/api/catalog'
import { useStore } from '@/store'

export const usePaymentMethods = (isActive?: boolean, enabled: boolean = true) => {
  const user = useStore(state => state.user);

  return useQuery({
    queryKey: ['payment-methods', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return fetchAllPages((cursor) =>
        call(api.GET('/api/v1/payment-methods', { params: { query: { status: toStatusQuery(isActive), cursor, limit: CATALOG_PAGE_SIZE } } })),
      )
    },
    enabled: !!user?.organizationId && enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  })
}

export const useCreatePaymentMethod = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async (createData: PaymentMethodRequest) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(api.POST('/api/v1/payment-methods', { body: createData }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['payment-methods', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error creando el método de pago:', error)
    }
  })
}

export const useActivePaymentMethods = (options?: { enabled?: boolean }) => {
  return usePaymentMethods(true, options?.enabled ?? true)
}

export const useAllPaymentMethods = () => {
  return usePaymentMethods()
}

export const useSoftDeletePaymentMethod = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async ({ paymentMethodId }: { paymentMethodId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      await call(api.DELETE('/api/v1/payment-methods/{id}', { params: { path: { id: paymentMethodId } } }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['payment-methods', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error eliminando el método de pago:', error)
    }
  })
}

export const useUpdatePaymentMethod = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async ({ paymentMethodId, updateData }: {
      paymentMethodId: string, updateData: UpdatePaymentMethodRequest
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(
        api.PATCH('/api/v1/payment-methods/{id}', { params: { path: { id: paymentMethodId } }, body: updateData }),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['payment-methods', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error actualizando el método de pago:', error)
    }
  })
}
