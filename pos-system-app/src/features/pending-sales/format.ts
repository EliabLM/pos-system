import type { PendingSale } from '@pos/dto-types';

const STATUS_LABEL: Record<PendingSale['status'], string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada por el propietario',
  CANCELLED: 'Cancelada',
};

/** What a venta pendiente de aprobación is called on screen, by its status. */
export const pendingStatusLabel = (status: PendingSale['status']) => STATUS_LABEL[status];

/** What is missing of a product: «Faltan 2 (quedan 1)». */
export function missingText(requested: number, available: number): string {
  const missing = requested - available;
  return `${missing === 1 ? 'Falta' : 'Faltan'} ${missing} (quedan ${available})`;
}
