import type { PendingSale } from '@pos/dto-types';

const STATUS_LABEL: Record<PendingSale['status'], string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada por el propietario',
  CANCELLED: 'Cancelada',
};

export const pendingStatusLabel = (status: PendingSale['status']) => STATUS_LABEL[status];

export function missingText(requested: number, available: number): string {
  const missing = requested - available;
  return `${missing === 1 ? 'Falta' : 'Faltan'} ${missing} (quedan ${available})`;
}

export function cancelledOnCloseNotice(count: number): string | null {
  if (count === 0) return null;
  return count === 1 ? 'Se canceló 1 venta pendiente de aprobación' : `Se cancelaron ${count} ventas pendientes de aprobación`;
}
