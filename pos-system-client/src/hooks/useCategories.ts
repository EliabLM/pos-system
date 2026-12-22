import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CategoryRequest, UpdateCategoryRequest } from '@pos/dto-types'
import { api } from '@/lib/api/client'
import { CATALOG_PAGE_SIZE, callCatalogApi as call, fetchAllPages, toStatusQuery } from '@/lib/api/catalog'
import { useStore } from '@/store'

export const useCategories = (isActive?: boolean) => {
  const user = useStore(state => state.user);

  return useQuery({
    queryKey: ['categories', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return fetchAllPages((cursor) =>
        call(api.GET('/api/v1/categories', { params: { query: { status: toStatusQuery(isActive), cursor, limit: CATALOG_PAGE_SIZE } } })),
      )
    },
    enabled: !!user?.organizationId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  })
}

export const useCreateCategory = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async (categoryData: CategoryRequest) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(api.POST('/api/v1/categories', { body: categoryData }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['categories', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error creando categoría:', error)
    }
  })
}

export const useActiveCategories = () => {
  return useCategories(true)
}

export const useAllCategories = () => {
  return useCategories()
}

export const useSoftDeleteCategory = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async ({ categoryId }: { categoryId: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      await call(api.DELETE('/api/v1/categories/{id}', { params: { path: { id: categoryId } } }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['categories', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error eliminando categoría:', error)
    }
  })
}

export const useUpdateCategory = () => {
  const queryClient = useQueryClient()
  const user = useStore(state => state.user);

  return useMutation({
    mutationFn: async (
      { categoryId,
        categoryData }:
        {
          categoryId: string,
          categoryData: UpdateCategoryRequest

        }) => {

      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      return call(
        api.PATCH('/api/v1/categories/{id}', { params: { path: { id: categoryId } }, body: categoryData }),
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['categories', user?.organizationId]
      })
    },
    onError: (error) => {
      console.error('Error actualizando categoría:', error)
    }
  })
}
