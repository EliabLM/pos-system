import type { PendingSaleStatus } from '@pos/core/prisma/browser';

const LABELS: Record<PendingSaleStatus, string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada por el propietario',
  CANCELLED: 'Cancelada',
};

/** What a venta pendiente de aprobación is called on screen, by its status (#326). */
export const pendingStatusLabel = (status: PendingSaleStatus): string => LABELS[status];

/** What closing a shift says about the ventas pendientes it cancelled (#329); null when there were none. */
export const cancelledOnCloseNotice = (count: number): string | null => {
  if (count === 0) return null;
  return count === 1
    ? 'Se canceló 1 venta pendiente de aprobación'
    : `Se cancelaron ${count} ventas pendientes de aprobación`;
};
