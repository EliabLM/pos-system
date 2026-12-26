import type { SupplierPayment } from '@pos/dto-types';

export const MAX_RECEIPTS = 3;
export const MAX_RECEIPT_MB = 5;

export const RECEIPT_HINT = `Opcional. Hasta ${MAX_RECEIPTS} fotos del recibo firmado o de la transferencia.`;
export const RECEIPT_FULL_HINT = `Ya tienes las ${MAX_RECEIPTS} fotos. Quita una para cambiarla.`;
export const RECEIPT_UPLOAD_FAILED = 'No se pudo subir la foto';

export const canAddReceipt = (count: number) => count < MAX_RECEIPTS;

export const receiptCountLabel = (count: number) => `${count} de ${MAX_RECEIPTS}`;

export const photosOf = (count: number) => (count === 1 ? '1 foto' : `${count} fotos`);

export const failedUploadText = (failed: number) =>
  `El pago quedó guardado, pero ${failed === 1 ? '1 foto no subió' : `${failed} fotos no subieron`}.`;

export const notUploadedText = (failed: number) =>
  `${failed === 1 ? '1 foto no subió' : `${failed} fotos no subieron`}. Revisa tu conexión y reintenta.`;

export const receiptSizeProblem = (bytes: number): string | null => {
  if (bytes <= MAX_RECEIPT_MB * 1024 * 1024) return null;
  const megabytes = Math.ceil(bytes / (1024 * 1024));
  return `Esa imagen pesa ${megabytes} MB. Elige una de máximo ${MAX_RECEIPT_MB} MB o toma la foto con la cámara.`;
};

export type ReceiptState = 'ready' | 'uploading' | 'failed';

export interface LocalReceipt {
  id: string;
  uri: string;
  key: string | null;
  state: ReceiptState | 'sent';
}

export interface ReceiptTarget {
  purchaseId: string;
  paymentId: string;
}

export interface ReceiptSteps<Target = ReceiptTarget> {
  upload: (uri: string) => Promise<string>;
  link: (key: string, target: Target) => Promise<unknown>;
}

export async function sendReceipt<Target = ReceiptTarget>(
  photo: Pick<LocalReceipt, 'uri' | 'key'>,
  targets: readonly Target[],
  steps: ReceiptSteps<Target>,
  remember: (key: string) => void,
): Promise<void> {
  let key = photo.key;
  if (key === null) {
    key = await steps.upload(photo.uri);
    remember(key);
  }
  for (const target of targets) await steps.link(key, target);
}

export type PaymentReceipt = SupplierPayment['receipts'][number];
