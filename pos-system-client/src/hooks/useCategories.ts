import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createCategory, getCategories, softDeleteCategory, updateCategory, type CreateCategoryInput, type UpdateCategoryInput } from '@/actions/category'
import { useStore } from '@/store'

export const useCategories = (isActive?: boolean) => {
  const user = useStore(state => state.user);

  return useQuery({
    queryKey: ['categories', user?.organizationId, isActive],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      const response = await getCategories(isActive)

      if (response.status !== 200) {
        throw new Error(response.message)
      }

      return response.data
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
    mutationFn: async (categoryData: CreateCategoryInput) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      const response = await createCategory(categoryData)

      if (response.status !== 201) {
        throw new Error(response.message)
      }

      return response.data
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

      const response = await softDeleteCategory(categoryId);

      if (response.status !== 200) {
        throw new Error(response.message)
      }

      return response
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
          categoryData: UpdateCategoryInput

        }) => {

      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada')
      }

      const response = await updateCategory(categoryId, categoryData)

      if (response.status !== 200) {
        throw new Error(response.message)
      }

      return response.data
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
