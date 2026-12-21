import { ApiClientError, uploadImage, unwrap } from '@pos/api-client';
import type { ProductDetail, UpdateProductRequest } from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { useRef } from 'react';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';

const patchProduct = (id: string, body: UpdateProductRequest) =>
  unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body }));

export function showSaved(product: ProductDetail) {
  queryClient.setQueryData(['product', product.id], product);
  void queryClient.invalidateQueries({ queryKey: ['products'] });
}

export const useChangePrice = (id: string) =>
  useMutation({ mutationFn: (salePrice: number) => patchProduct(id, { salePrice }), onSuccess: showSaved });

export function useUploadedPhoto() {
  const uploaded = useRef<{ uri: string; key: string } | null>(null);
  return {
    async keyOf(uri: string) {
      if (uploaded.current?.uri !== uri) {
        const { key } = await uploadImage(api, new File(uri));
        uploaded.current = { uri, key };
      }
      return uploaded.current.key;
    },
    forget() {
      uploaded.current = null;
    },
    forgetIfRefused(error: Error) {
      if (error instanceof ApiClientError && !isOutcomeUnknown(error)) uploaded.current = null;
    },
  };
}

export function useChangePhoto(id: string) {
  const uploaded = useUploadedPhoto();
  return useMutation({
    mutationFn: async (uri: string) => patchProduct(id, { imageKey: await uploaded.keyOf(uri) }),
    onSuccess: (product) => {
      uploaded.forget();
      showSaved(product);
    },
    onError: uploaded.forgetIfRefused,
  });
}
