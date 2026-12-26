import { ApiClientError, unwrap, uploadPaymentReceipt } from '@pos/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { useRef, useState } from 'react';

import { api, getCookie, queryClient, useKnownMe } from '@/features/session/app-session';
import {
  RECEIPT_UPLOAD_FAILED,
  sendReceipt,
  type LocalReceipt,
  type ReceiptTarget,
} from './receipt-photos';

const COOKIE = ['session-cookie'];

export const useReceiptsEnabled = () => useKnownMe()?.features.paymentReceipts === true;

export function useReceiptImage(url: string) {
  const cookie = useQuery({ queryKey: COOKIE, queryFn: async () => (await getCookie()) ?? null, staleTime: 60_000 });
  return cookie.data ? { uri: url, headers: { Cookie: cookie.data } } : null;
}

export const messageOf = (error: unknown): string =>
  error instanceof ApiClientError && error.problem.detail ? error.problem.detail : RECEIPT_UPLOAD_FAILED;

export const uploadReceipt = async (uri: string) => (await uploadPaymentReceipt(api, new File(uri))).key;

const linkToPayment = (key: string, target: ReceiptTarget) =>
  unwrap(
    api.POST('/api/v1/purchases/{id}/payments/{paymentId}/receipts', {
      params: { path: { id: target.purchaseId, paymentId: target.paymentId } },
      body: { key },
    }),
  );

export const refreshPurchases = () => queryClient.invalidateQueries({ queryKey: ['purchases'] });

export const useReceiptPhotos = () =>
  useReceiptUploads<ReceiptTarget>(linkToPayment, refreshPurchases);

export function useReceiptUploads<Target>(link: (key: string, target: Target) => Promise<unknown>, refresh: () => Promise<unknown>) {
  const [photos, setPhotos] = useState<LocalReceipt[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counter = useRef(0);

  const patch = (id: string, change: Partial<LocalReceipt>) =>
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, ...change } : photo)));

  async function send(targets: readonly Target[], waiting: readonly LocalReceipt[]): Promise<number> {
    setUploading(true);
    setError(null);
    let failed = 0;
    for (const photo of waiting) {
      patch(photo.id, { state: 'uploading' });
      try {
        await sendReceipt(photo, targets, { upload: uploadReceipt, link }, (key) => patch(photo.id, { key }));
        patch(photo.id, { state: 'sent' });
      } catch (failure) {
        failed += 1;
        setError(messageOf(failure));
        patch(photo.id, { state: 'failed' });
      }
    }
    await refresh();
    setUploading(false);
    return failed;
  }

  return {
    photos,
    unsent: photos.filter((photo) => photo.state !== 'sent'),
    count: photos.length,
    failed: photos.filter((photo) => photo.state === 'failed').length,
    uploading,
    error,
    add: (uri: string): LocalReceipt => {
      counter.current += 1;
      const photo: LocalReceipt = { id: `local-${counter.current}`, uri, key: null, state: 'ready' };
      setPhotos((current) => [...current, photo]);
      return photo;
    },
    remove: (id: string) => setPhotos((current) => current.filter((photo) => photo.id !== id)),
    clear: () => setPhotos([]),
    clearSent: () => setPhotos((current) => current.filter((photo) => photo.state !== 'sent')),
    send,
  };
}

export const useRemoveReceipt = (purchaseId: string, paymentId: string) =>
  useMutation({
    mutationFn: (receiptId: string) =>
      unwrap(
        api.DELETE('/api/v1/purchases/{id}/payments/{paymentId}/receipts/{receiptId}', {
          params: { path: { id: purchaseId, paymentId, receiptId } },
        }),
      ),
    onSettled: refreshPurchases,
  });
