import type { PendingSaleStatus } from '@pos/core/prisma/browser';

const LABELS: Record<PendingSaleStatus, string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada por el propietario',
  CANCELLED: 'Cancelada',
};

export const pendingStatusLabel = (status: PendingSaleStatus): string => LABELS[status];

export const cancelledOnCloseNotice = (count: number): string | null => {
  if (count === 0) return null;
  return count === 1
    ? 'Se canceló 1 venta pendiente de aprobación'
    : `Se cancelaron ${count} ventas pendientes de aprobación`;
};
