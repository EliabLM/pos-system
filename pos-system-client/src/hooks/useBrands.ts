import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BrandRequest, UpdateBrandRequest } from '@pos/dto-types'
import { api } from '@/lib/api/client'
import { CATALOG_PAGE_SIZE, callCatalogApi as call, fetchAllPages, toStatusQuery } from '@/lib/api/catalog'
import { useStore } from '@/store'

export const useBrands = (isActive?: boolean) => {
  const user = useStore(state => state.user);

  return useQuery({
    queryKey: ['brands', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return fetchAllPages((cursor) =>
        call(api.GET('/api/v1/brands', { params: { query: { status: toStatusQuery(isActive), cursor, limit: CATALOG_PAGE_SIZE } } })),
      )
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  })
}

export const useCreateBrand = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async (brandData: BrandRequest) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(api.POST('/api/v1/brands', { body: brandData }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['brands', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error creando la marca:', error)
    }
  })
}

export const useActiveBrands = () => {
  return useBrands(true)
}

export const useAllBrands = () => {
  return useBrands()
}

export const useSoftDeleteBrand = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async ({ brandId }: { brandId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      await call(api.DELETE('/api/v1/brands/{id}', { params: { path: { id: brandId } } }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['brands', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error eliminando la marca:', error)
    }
  })
}

export const useUpdateBrand = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async ({ brandId, brandData }: {
      brandId: string, brandData: UpdateBrandRequest
    }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(
        api.PATCH('/api/v1/brands/{id}', { params: { path: { id: brandId } }, body: brandData }),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['brands', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error actualizando la marca:', error)
    }
  })
}
