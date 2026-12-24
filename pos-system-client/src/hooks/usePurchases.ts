import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { unwrap } from '@pos/api-client';
import type {
  CreateOpeningBalanceRequest,
  Purchase as ApiPurchase,
  PurchaseSummary,
  ReceivePurchaseRequest,
  ReceivedPurchase,
  RecordSupplierDiscountRequest,
  RecordSupplierPaymentRequest,
  SetPaymentPlanRequest,
  SupplierDiscount,
  SupplierPayment,
  UpdateOpeningBalanceRequest,
  UpdateSupplierDiscountRequest,
  UpdateSupplierPaymentRequest,
} from '@pos/dto-types';
import { useIdempotentMutation } from '@/hooks/useIdempotentMutation';
import { api } from '@/lib/api/client';
import { useStore } from '@/store';

type PurchaseStatus = PurchaseSummary['status'];
type PurchaseKind = PurchaseSummary['kind'];
type PurchasePaymentStatus = PurchaseSummary['paymentStatus'];

export type SupplierPaymentView = SupplierPayment;
export type SupplierDiscountView = SupplierDiscount;
export type RecordDiscountInput = RecordSupplierDiscountRequest;
export type UpdateDiscountInput = UpdateSupplierDiscountRequest;
export type RecordPaymentInput = RecordSupplierPaymentRequest;
export type UpdatePaymentInput = UpdateSupplierPaymentRequest;

interface PurchaseFilters {
  kind?: PurchaseKind;
  supplierId?: string;
  status?: PurchaseStatus;
  paymentStatus?: NonNullable<PurchasePaymentStatus>;
  overdue?: 'true' | 'false';
  from?: string;
  to?: string;
}

interface PurchasePagination {
  limit?: number;
}

export interface PurchaseRow {
  id: string;
  purchaseNumber: string;
  status: PurchaseStatus;
  kind: PurchaseKind;
  stillOwed: boolean;
  balanceDate: string | null;
  total: number;
  purchaseDate: string;
  receivedDate: string | null;
  supplier: { id: string; name: string };
  _count: { purchaseItems: number };
  paid: number;
  discounted: number;
  balance: number;
  paymentStatus: PurchasePaymentStatus;
  overdue: number;
}

export interface PurchaseDetail {
  id: string;
  purchaseNumber: string;
  status: PurchaseStatus;
  kind: PurchaseKind;
  stillOwed: boolean;
  balanceDate: string | null;
  total: number;
  purchaseDate: string;
  receivedDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  supplier: ApiPurchase['supplier'];
  purchaseItems: {
    id: string;
    quantity: number;
    unitPrice: number;
    product: { id: string; name: string };
  }[];
  paid: number;
  balance: number;
  paymentStatus: PurchasePaymentStatus;
  overdue: number;
  plan: ApiPurchase['plan'];
  installments: ApiPurchase['installments'];
  nextInstallment: ApiPurchase['nextInstallment'];
  payments: SupplierPaymentView[];
  discounted: number;
  discounts: SupplierDiscountView[];
}

export type PaymentPlanInput = SetPaymentPlanRequest;

export type ReceiveTerms = ReceivePurchaseRequest;

export type ReceivedPurchaseView = PurchaseDetail & { belowCost: ReceivedPurchase['belowCost'] };

interface CreatePurchaseParams {
  purchaseData: { supplierId: string; purchaseDate: Date; notes: string | null };
  purchaseItems: { productId: string; quantity: number; unitPrice: number }[];
}

const PAGE_LIMIT = 100;

const toRow = (purchase: PurchaseSummary): PurchaseRow => ({
  id: purchase.id,
  purchaseNumber: purchase.purchaseNumber,
  status: purchase.status,
  kind: purchase.kind,
  stillOwed: purchase.stillOwed,
  balanceDate: purchase.balanceDate,
  total: purchase.total,
  purchaseDate: purchase.purchaseDate,
  receivedDate: purchase.receivedDate,
  supplier: purchase.supplier,
  _count: { purchaseItems: purchase.itemCount },
  paid: purchase.paid,
  discounted: purchase.discounted,
  balance: purchase.balance,
  paymentStatus: purchase.paymentStatus,
  overdue: purchase.overdue,
});

const toDetail = (purchase: ApiPurchase): PurchaseDetail => ({
  id: purchase.id,
  purchaseNumber: purchase.purchaseNumber,
  status: purchase.status,
  kind: purchase.kind,
  stillOwed: purchase.stillOwed,
  balanceDate: purchase.balanceDate,
  total: purchase.total,
  purchaseDate: purchase.purchaseDate,
  receivedDate: purchase.receivedDate,
  notes: purchase.notes,
  createdAt: purchase.createdAt,
  updatedAt: purchase.updatedAt,
  supplier: purchase.supplier,
  purchaseItems: purchase.items.map((item) => ({
    id: item.id,
    quantity: item.quantity,
    unitPrice: item.unitCost,
    product: { id: item.productId, name: item.productName },
  })),
  paid: purchase.paid,
  discounted: purchase.discounted,
  balance: purchase.balance,
  paymentStatus: purchase.paymentStatus,
  overdue: purchase.overdue,
  plan: purchase.plan,
  installments: purchase.installments,
  nextInstallment: purchase.nextInstallment,
  payments: purchase.payments,
  discounts: purchase.discounts,
});

export const usePurchases = (filters?: PurchaseFilters, pagination?: PurchasePagination) => {
  const user = useStore((state) => state.user);

  return useQuery({
    queryKey: ['purchases', user?.organizationId, filters, pagination],
    queryFn: async () => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const page = await unwrap(
        api.GET('/api/v1/purchases', {
          params: { query: { ...filters, limit: pagination?.limit ?? PAGE_LIMIT } },
        }),
      );
      const purchases = page.data.map(toRow);
      return { purchases, total: purchases.length };
    },
    enabled: !!user?.organizationId,
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const usePurchaseById = (purchaseId: string | null) => {
  return useQuery({
    queryKey: ['purchase', purchaseId],
    queryFn: async () => {
      if (!purchaseId) {
        return null;
      }

      return toDetail(await unwrap(api.GET('/api/v1/purchases/{id}', { params: { path: { id: purchaseId } } })));
    },
    enabled: !!purchaseId,
    staleTime: 3 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const useCreatePurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async ({ purchaseData, purchaseItems }: CreatePurchaseParams, idempotencyKey) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return toDetail(
        await unwrap(
          api.POST('/api/v1/purchases', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              supplierId: purchaseData.supplierId,
              purchaseDate: purchaseData.purchaseDate.toISOString(),
              notes: purchaseData.notes,
              items: purchaseItems.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                unitCost: item.unitPrice,
              })),
            },
          }),
        ),
      );
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: ['purchases', user?.organizationId],
        });

        toast.success('Compra creada exitosamente');
      },
      onError: (error) => {
        console.error('Error creando la compra:', error);
        toast.error(error.message || 'Error al crear la compra');
      },
    },
  );
};

export const useReceivePurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async ({ purchaseId, terms }: { purchaseId: string; terms?: ReceiveTerms }, idempotencyKey) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      const received = await unwrap(
        api.POST('/api/v1/purchases/{id}/receive', {
          params: { path: { id: purchaseId }, header: { 'Idempotency-Key': idempotencyKey } },
          ...(terms ? { body: terms } : {}),
        }),
      );
      return { ...toDetail(received), belowCost: received.belowCost } satisfies ReceivedPurchaseView;
    },
    {
      onSuccess: (data, variables) => {
        queryClient.invalidateQueries({
          queryKey: ['purchases', user?.organizationId],
        });
        queryClient.invalidateQueries({
          queryKey: ['purchase', variables.purchaseId],
        });

        queryClient.invalidateQueries({
          queryKey: ['products', user?.organizationId],
        });

        queryClient.invalidateQueries({
          queryKey: ['stockMovements'],
        });
      },
    },
  );
};

export const useCancelPurchase = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async ({ purchaseId, reason }: { purchaseId: string; reason?: string }) => {
      if (!user?.organizationId) {
        throw new Error('Usuario no tiene organización asignada');
      }

      return toDetail(
        await unwrap(
          api.POST('/api/v1/purchases/{id}/cancel', {
            params: { path: { id: purchaseId } },
            body: { reason: reason ?? '' },
          }),
        ),
      );
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['purchases', user?.organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ['purchase', variables.purchaseId],
      });

      toast.success('Compra cancelada exitosamente');
    },
    onError: (error) => {
      console.error('Error cancelando la compra:', error);
      toast.error(error.message || 'Error al cancelar la compra');
    },
  });
};

export const useRecordPurchasePayment = (purchaseId: string) => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async (input: RecordPaymentInput, idempotencyKey) => {
      const result = await unwrap(
        api.POST('/api/v1/purchases/{id}/payments', {
          params: { path: { id: purchaseId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      );
      return { payment: result.payment, purchase: toDetail(result.purchase) };
    },
    {
      onSuccess: (result) => {
        queryClient.setQueryData(['purchase', purchaseId], result.purchase);
        queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
      },
    },
  );
};

const useRefreshedPurchase = (purchaseId: string) => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return (purchase: ApiPurchase) => {
    const detail = toDetail(purchase);
    queryClient.setQueryData(['purchase', purchaseId], detail);
    queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
    return detail;
  };
};

export const useUpdatePurchasePayment = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async ({ paymentId, changes }: { paymentId: string; changes: UpdatePaymentInput }) => {
      const result = await unwrap(
        api.PATCH('/api/v1/purchases/{id}/payments/{paymentId}', {
          params: { path: { id: purchaseId, paymentId } },
          body: changes,
        }),
      );
      return { payment: result.payment, purchase: refresh(result.purchase) };
    },
  });
};

export const useDeletePurchasePayment = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async (paymentId: string) =>
      refresh(
        await unwrap(
          api.DELETE('/api/v1/purchases/{id}/payments/{paymentId}', { params: { path: { id: purchaseId, paymentId } } }),
        ),
      ),
  });
};

export const useRecordPurchaseDiscount = (purchaseId: string) => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async (input: RecordDiscountInput, idempotencyKey) => {
      const result = await unwrap(
        api.POST('/api/v1/purchases/{id}/discounts', {
          params: { path: { id: purchaseId }, header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        }),
      );
      return { discount: result.discount, purchase: toDetail(result.purchase) };
    },
    {
      onSuccess: (result) => {
        queryClient.setQueryData(['purchase', purchaseId], result.purchase);
        queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
      },
    },
  );
};

export const useUpdatePurchaseDiscount = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async ({ discountId, changes }: { discountId: string; changes: UpdateDiscountInput }) => {
      const result = await unwrap(
        api.PATCH('/api/v1/purchases/{id}/discounts/{discountId}', {
          params: { path: { id: purchaseId, discountId } },
          body: changes,
        }),
      );
      return { discount: result.discount, purchase: refresh(result.purchase) };
    },
  });
};

export const useDeletePurchaseDiscount = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async (discountId: string) =>
      refresh(
        await unwrap(
          api.DELETE('/api/v1/purchases/{id}/discounts/{discountId}', { params: { path: { id: purchaseId, discountId } } }),
        ),
      ),
  });
};

export const useSetPaymentPlan = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async (input: PaymentPlanInput) =>
      refresh(await unwrap(api.POST('/api/v1/purchases/{id}/payment-plan', { params: { path: { id: purchaseId } }, body: input }))),
  });
};

export const useRemovePaymentPlan = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async () =>
      refresh(await unwrap(api.DELETE('/api/v1/purchases/{id}/payment-plan', { params: { path: { id: purchaseId } } }))),
  });
};

export type NewOpeningBalanceInput = CreateOpeningBalanceRequest;
export type OpeningBalanceChangesInput = UpdateOpeningBalanceRequest;

export const useCreateOpeningBalance = () => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useIdempotentMutation(
    async (input: NewOpeningBalanceInput, idempotencyKey) =>
      toDetail(
        await unwrap(
          api.POST('/api/v1/opening-balances', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: input,
          }),
        ),
      ),
    {
      onSuccess: (created) => {
        queryClient.setQueryData(['purchase', created.id], created);
        queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
      },
    },
  );
};

export const useUpdateOpeningBalance = (id: string) => {
  const refresh = useRefreshedPurchase(id);

  return useMutation({
    mutationFn: async (changes: OpeningBalanceChangesInput) =>
      refresh(await unwrap(api.PATCH('/api/v1/opening-balances/{id}', { params: { path: { id } }, body: changes }))),
  });
};

export const useDeleteOpeningBalance = (id: string) => {
  const queryClient = useQueryClient();
  const user = useStore((state) => state.user);

  return useMutation({
    mutationFn: async () => unwrap(api.DELETE('/api/v1/opening-balances/{id}', { params: { path: { id } } })),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['purchase', id] });
      queryClient.invalidateQueries({ queryKey: ['purchases', user?.organizationId] });
    },
  });
};

export const useMarkStillOwed = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async () =>
      refresh(await unwrap(api.POST('/api/v1/purchases/{id}/still-owed', { params: { path: { id: purchaseId } } }))),
  });
};

export const useUndoStillOwed = (purchaseId: string) => {
  const refresh = useRefreshedPurchase(purchaseId);

  return useMutation({
    mutationFn: async () =>
      refresh(await unwrap(api.DELETE('/api/v1/purchases/{id}/still-owed', { params: { path: { id: purchaseId } } }))),
  });
};
