import { unwrap } from '@pos/api-client';
import type { ProductRequest } from '@pos/dto-types';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, leavesDoubtOpen } from '@/features/session/idempotent-mutation';
import { showSaved, useUploadedPhoto } from './use-edit-product';

const PAGE = 100;

interface PageOf<Item> {
  data: Item[];
  pageInfo: { nextCursor: string | null };
}

async function everyPage<Item>(read: (query: { limit: number; cursor?: string }) => Promise<PageOf<Item>>) {
  const items: Item[] = [];
  let cursor: string | null = null;
  do {
    const page: PageOf<Item> = await read({ limit: PAGE, ...(cursor ? { cursor } : {}) });
    items.push(...page.data);
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  return items;
}

export function useProductFormCatalogs() {
  const categories = useQuery({
    queryKey: ['product-form', 'categories'],
    queryFn: () => everyPage((query) => unwrap(api.GET('/api/v1/categories', { params: { query } }))),
  });
  const brands = useQuery({
    queryKey: ['product-form', 'brands'],
    queryFn: () => everyPage((query) => unwrap(api.GET('/api/v1/brands', { params: { query } }))),
  });
  const units = useQuery({
    queryKey: ['product-form', 'units'],
    queryFn: () => everyPage((query) => unwrap(api.GET('/api/v1/unit-measures', { params: { query } }))),
  });
  const businessType = useQuery({
    queryKey: ['business-config', 'type'],
    queryFn: async () => (await unwrap(api.GET('/api/v1/business-config'))).businessType,
  });
  return { categories, brands, units, businessType };
}

export interface NewProduct {
  photo: string | null;
  body: ProductRequest;
}

export class PhotoNotUploaded extends Error {
  constructor(readonly reason: Error) {
    super(reason.message);
  }
}

export const isSaveUnknown = (error: Error) => !(error instanceof PhotoNotUploaded) && isOutcomeUnknown(error);

export const saysNothingOfEarlierSave = (error: Error) =>
  error instanceof PhotoNotUploaded || isOutcomeUnknown(error) || leavesDoubtOpen(error);

export function useCreateProduct() {
  const uploaded = useUploadedPhoto();
  return useMutation({
    mutationFn: async ({ photo, body }: NewProduct) => {
      if (!photo) return unwrap(api.POST('/api/v1/products', { body }));
      const imageKey = await uploaded.keyOf(photo).catch((error: Error) => {
        throw new PhotoNotUploaded(error);
      });
      return unwrap(api.POST('/api/v1/products', { body: { ...body, imageKey } }));
    },
    onSuccess: (product) => {
      uploaded.forget();
      showSaved(product);
    },
    onError: uploaded.forgetIfRefused,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['products'] }),
  });
}
