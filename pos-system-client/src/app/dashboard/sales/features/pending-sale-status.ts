import type { PendingSaleStatus } from '@pos/core/prisma/browser';

const LABELS: Record<PendingSaleStatus, string> = {
  PENDING: 'Pendiente de aprobación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada por el propietario',
  CANCELLED: 'Cancelada',
};

/** What a venta pendiente de aprobación is called on screen, by its status (#326). */
export const pendingStatusLabel = (status: PendingSaleStatus): string => LABELS[status];
