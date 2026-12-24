import { unwrap } from '@pos/api-client';
import type {
  Purchase,
  RecordSupplierDiscountRequest,
  RecordSupplierPaymentRequest,
  SetPaymentPlanRequest,
  UpdateSupplierDiscountRequest,
  UpdateSupplierPaymentRequest,
} from '@pos/dto-types';
import { useMutation } from '@tanstack/react-query';

import { api, queryClient } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';

const keep = (purchase: Purchase) => queryClient.setQueryData(['purchases', 'detail', purchase.id], purchase);

const refresh = () => queryClient.invalidateQueries({ queryKey: ['purchases'] });

const settled = (_: unknown, error: Error | null) => {
  if (error && isOutcomeUnknown(error)) return;
  void refresh();
};

export const useRecordPayment = (id: string) =>
  useIdempotentMutation(
    (body: RecordSupplierPaymentRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/purchases/{id}/payments', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: ({ purchase }) => keep(purchase), onSettled: settled },
  );

export const useUpdatePayment = (id: string) =>
  useMutation({
    mutationFn: ({ paymentId, changes }: { paymentId: string; changes: UpdateSupplierPaymentRequest }) =>
      unwrap(
        api.PATCH('/api/v1/purchases/{id}/payments/{paymentId}', {
          params: { path: { id, paymentId } },
          body: changes,
        }),
      ),
    onSuccess: ({ purchase }) => keep(purchase),
    onSettled: refresh,
  });

export const useDeletePayment = (id: string) =>
  useMutation({
    mutationFn: (paymentId: string) =>
      unwrap(api.DELETE('/api/v1/purchases/{id}/payments/{paymentId}', { params: { path: { id, paymentId } } })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useSetPlan = (id: string) =>
  useMutation({
    mutationFn: (body: SetPaymentPlanRequest) =>
      unwrap(api.POST('/api/v1/purchases/{id}/payment-plan', { params: { path: { id } }, body })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useRemovePlan = (id: string) =>
  useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/purchases/{id}/payment-plan', { params: { path: { id } } })),
    onSuccess: keep,
    onSettled: refresh,
  });

export const useRecordDiscount = (id: string) =>
  useIdempotentMutation(
    (body: RecordSupplierDiscountRequest, key: string) =>
      unwrap(
        api.POST('/api/v1/purchases/{id}/discounts', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    { onSuccess: ({ purchase }) => keep(purchase), onSettled: settled },
  );

export const useUpdateDiscount = (id: string) =>
  useMutation({
    mutationFn: ({ discountId, changes }: { discountId: string; changes: UpdateSupplierDiscountRequest }) =>
      unwrap(
        api.PATCH('/api/v1/purchases/{id}/discounts/{discountId}', {
          params: { path: { id, discountId } },
          body: changes,
        }),
      ),
    onSuccess: ({ purchase }) => keep(purchase),
    onSettled: refresh,
  });

export const useDeleteDiscount = (id: string) =>
  useMutation({
    mutationFn: (discountId: string) =>
      unwrap(api.DELETE('/api/v1/purchases/{id}/discounts/{discountId}', { params: { path: { id, discountId } } })),
    onSuccess: keep,
    onSettled: refresh,
  });
