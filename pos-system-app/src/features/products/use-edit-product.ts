import { ApiClientError, uploadImage, unwrap } from '@pos/api-client';
import type { ProductDetail, UpdateProductRequest } from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { useRef } from 'react';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';

const patchProduct = (id: string, body: UpdateProductRequest) =>
  unwrap(api.PATCH('/api/v1/products/{id}', { params: { path: { id } }, body }));

/** The detail shows what the API saved at once; the lists are read again. */
function showSaved(product: ProductDetail) {
  queryClient.setQueryData(['product', product.id], product);
  void queryClient.invalidateQueries({ queryKey: ['products'] });
}

/**
 * Changes the sale price (owner only). No `Idempotency-Key`: sending the same
 * price again changes nothing.
 */
export const useChangePrice = (id: string) =>
  useMutation({ mutationFn: (salePrice: number) => patchProduct(id, { salePrice }), onSuccess: showSaved });

/**
 * Changes the photo (owner only) with the one at `uri` of the phone: uploads it
 * and only then points the product to it, so the product never has half an image.
 * A retry after the upload worked sends only the second step.
 */
export function useChangePhoto(id: string) {
  const uploaded = useRef<{ uri: string; key: string } | null>(null);
  return useMutation({
    mutationFn: async (uri: string) => {
      if (uploaded.current?.uri !== uri) {
        // A `File`, not `{ uri, name, type }`: the `fetch` of Expo cannot send the latter.
        const { key } = await uploadImage(api, new File(uri));
        uploaded.current = { uri, key };
      }
      return patchProduct(id, { imageKey: uploaded.current.key });
    },
    onSuccess: (product) => {
      // Saved: another photo at the same address is a new one, and is uploaded.
      uploaded.current = null;
      showSaved(product);
    },
    onError: (error) => {
      // The API said no to that key: another attempt uploads again.
      if (error instanceof ApiClientError && !isOutcomeUnknown(error)) uploaded.current = null;
    },
  });
}
