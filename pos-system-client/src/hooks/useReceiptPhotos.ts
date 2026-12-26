import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiClientError, unwrap, uploadPaymentReceipt } from '@pos/api-client';
import { api } from '@/lib/api/client';
import {
  receiptFileProblem,
  sendReceiptPhotoToTargets,
  type ReceiptTarget,
} from '@/app/dashboard/purchases/features/payment-receipts';
import type { ReceiptTile, ReceiptTileState } from '@/app/dashboard/purchases/features/receipt-field';
import { useStore } from '@/store';

interface PendingPhoto {
  id: string;
  file: File;
  src: string;
  key: string | null;
  state: ReceiptTileState | 'done';
}

const UPLOAD_FAILED = 'No se pudo subir la foto';

const messageOf = (error: unknown): string =>
  error instanceof ApiClientError && error.problem.detail ? error.problem.detail : UPLOAD_FAILED;

interface ReceiptPhotosConfig<T> {
  link: (key: string, target: T) => Promise<unknown>;
  refresh: () => void;
}

const purchaseLink = (key: string, target: ReceiptTarget) =>
  unwrap(
    api.POST('/api/v1/purchases/{id}/payments/{paymentId}/receipts', {
      params: { path: { id: target.purchaseId, paymentId: target.paymentId } },
      body: { key },
    }),
  );

export function useReceiptPhotos() {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return useReceiptPhotosWith<ReceiptTarget>({
    link: purchaseLink,
    refresh: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase'] });
      queryClient.invalidateQueries({ queryKey: ['purchases', organizationId] });
    },
  });
}

export interface LoanReceiptTarget {
  loanId: string;
  paymentId: string | null;
}

const loanLink = (key: string, target: LoanReceiptTarget) =>
  target.paymentId === null
    ? unwrap(api.POST('/api/v1/loans/{id}/receipts', { params: { path: { id: target.loanId } }, body: { key } }))
    : unwrap(
        api.POST('/api/v1/loans/{id}/payments/{paymentId}/receipts', {
          params: { path: { id: target.loanId, paymentId: target.paymentId } },
          body: { key },
        }),
      );

export function useLoanReceiptPhotos() {
  const queryClient = useQueryClient();
  const organizationId = useStore((state) => state.user?.organizationId);
  return useReceiptPhotosWith<LoanReceiptTarget>({
    link: loanLink,
    refresh: () => queryClient.invalidateQueries({ queryKey: ['loans', organizationId] }),
  });
}

function useReceiptPhotosWith<T>(config: ReceiptPhotosConfig<T>) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const shown = useRef<PendingPhoto[]>([]);
  shown.current = photos;

  useEffect(() => () => shown.current.forEach((photo) => URL.revokeObjectURL(photo.src)), []);

  const patch = (id: string, change: Partial<PendingPhoto>) =>
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, ...change } : photo)));

  const add = (files: File[]) => {
    setError(null);
    const accepted: PendingPhoto[] = [];
    for (const file of files) {
      const problem = receiptFileProblem(file);
      if (problem) setError(problem);
      else accepted.push({ id: crypto.randomUUID(), file, src: URL.createObjectURL(file), key: null, state: 'ready' });
    }
    setPhotos((current) => [...current, ...accepted]);
  };

  const remove = (id: string) => {
    setPhotos((current) => {
      const removed = current.find((photo) => photo.id === id);
      if (removed) URL.revokeObjectURL(removed.src);
      return current.filter((photo) => photo.id !== id);
    });
  };

  const clear = () => {
    shown.current.forEach((photo) => URL.revokeObjectURL(photo.src));
    setPhotos([]);
    setError(null);
  };

  const send = async (targets: readonly T[]): Promise<number> => {
    setUploading(true);
    let failed = 0;
    for (const photo of shown.current.filter((item) => item.state !== 'done')) {
      patch(photo.id, { state: 'uploading' });
      try {
        await sendReceiptPhotoToTargets(
          photo,
          targets,
          { upload: async (file) => (await uploadPaymentReceipt(api, file, file.name)).key, link: config.link },
          (key) => patch(photo.id, { key }),
        );
        patch(photo.id, { state: 'done' });
      } catch (failure) {
        failed += 1;
        setError(messageOf(failure));
        patch(photo.id, { state: 'failed' });
      }
    }
    setUploading(false);
    config.refresh();
    return failed;
  };

  const tiles: ReceiptTile[] = photos.map((photo) => ({
    id: photo.id,
    src: photo.src,
    state: photo.state === 'done' ? 'ready' : photo.state,
  }));

  return {
    count: photos.length,
    tiles,
    failed: photos.filter((photo) => photo.state === 'failed').length,
    error,
    clearError: () => setError(null),
    uploading,
    add,
    remove,
    clear,
    send,
  };
}
