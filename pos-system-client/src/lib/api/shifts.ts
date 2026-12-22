import type { CurrentShift, Shift, ShiftHistoryItem, ShiftReport } from '@pos/dto-types';

export type CashMovement = CurrentShift['movements'][number];

interface Reference {
  id: string;
  name: string;
}

interface RegisterView extends Reference {
  store: Reference;
}

export interface ShiftView {
  id: string;
  status: Shift['status'];
  openedAt: string;
  base: number;
  cashRegister: RegisterView;
  openedBy: Reference;
  countedCash: number | null;
  expectedCash: number | null;
  difference: number | null;
}

export interface ShiftHistoryView {
  id: string;
  status: ShiftHistoryItem['status'];
  openedAt: string;
  closedAt: string | null;
  forced: boolean;
  cashRegister: RegisterView;
  openedBy: Reference;
  count: ShiftClosePreview | null;
}

export interface ShiftClosePreview {
  expectedCash: number;
  countedCash: number;
  difference: number;
}

export interface OpenShiftContext {
  shift: ShiftView;
  lastSellerId: string | null;
  movements: CashMovement[];
}

export type ShiftReportView = Omit<ShiftReport, 'shift'> & {
  shift: Omit<ShiftReport['shift'], 'store' | 'lastCountedCash'> & {
    cashRegister: RegisterView;
    proposedBase: number | null;
  };
};

export type ShiftCloseReport = ShiftReportView & { cancelledPendingSales: number };

export interface ShiftsFilter {
  date?: string;
  cashRegisterId?: string;
}

export const SHIFTS_PAGE_SIZE = 50;

export const toShiftView = (shift: Shift): ShiftView => ({
  id: shift.id,
  status: shift.status,
  openedAt: shift.openedAt,
  base: shift.base,
  cashRegister: { ...shift.cashRegister, store: shift.store },
  openedBy: shift.openedBy,
  countedCash: shift.count?.countedCash ?? null,
  expectedCash: shift.count?.expectedCash ?? null,
  difference: shift.count?.difference ?? null,
});

export const toShiftHistoryView = (item: ShiftHistoryItem): ShiftHistoryView => ({
  id: item.id,
  status: item.status,
  openedAt: item.openedAt,
  closedAt: item.closedAt,
  forced: item.forced,
  cashRegister: { ...item.cashRegister, store: item.store },
  openedBy: item.openedBy,
  count: item.count,
});

export const toOpenShiftContext = ({ shift, lastSellerId, movements }: CurrentShift): OpenShiftContext | null =>
  shift ? { shift: toShiftView(shift), lastSellerId, movements } : null;

export const toCountPreview = (shift: Shift): ShiftClosePreview => {
  if (!shift.count) throw new Error('El turno no tiene conteo');
  const { expectedCash, countedCash, difference } = shift.count;
  return { expectedCash, countedCash, difference };
};

export const toShiftReport = ({ shift, ...rest }: ShiftReport): ShiftReportView => {
  const { store, lastCountedCash, ...fields } = shift;
  return { ...rest, shift: { ...fields, cashRegister: { ...shift.cashRegister, store }, proposedBase: lastCountedCash } };
};

export const toCloseReport = (report: ShiftReport, cancelledPendingSales: number): ShiftCloseReport => ({
  ...toShiftReport(report),
  cancelledPendingSales,
});
