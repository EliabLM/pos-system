import { businessDayKey, businessDayStart } from './business-day.js';

export interface WriteOffWindow {
  markedAt: Date;
  undoneAt: Date | null;
}

export interface WriteOffPayment {
  amount: number;
  createdAt: Date;
}

export interface WriteOffFigures {
  lost: number;
  recovered: number;
  stillLost: number;
}

const cents = (value: number) => Math.round(value * 100);

export function isRecoveredPayment(payment: Pick<WriteOffPayment, 'createdAt'>, writeOff: WriteOffWindow): boolean {
  const after = payment.createdAt.getTime() > writeOff.markedAt.getTime();
  return after && (writeOff.undoneAt === null || payment.createdAt.getTime() < writeOff.undoneAt.getTime());
}

export function writeOffFigures(total: number, writeOff: WriteOffWindow, payments: WriteOffPayment[]): WriteOffFigures {
  const before = payments
    .filter((payment) => payment.createdAt.getTime() <= writeOff.markedAt.getTime())
    .reduce((sum, payment) => sum + cents(payment.amount), 0);
  const recovered = payments
    .filter((payment) => isRecoveredPayment(payment, writeOff))
    .reduce((sum, payment) => sum + cents(payment.amount), 0);
  const lost = Math.max(0, cents(total) - before);
  return { lost: lost / 100, recovered: recovered / 100, stillLost: Math.max(0, lost - recovered) / 100 };
}

export const earliestRecoveryDate = (writeOff: Pick<WriteOffWindow, 'markedAt'>): Date =>
  businessDayStart(businessDayKey(writeOff.markedAt));

export function recoveryDateMessage(writeOff: Pick<WriteOffWindow, 'markedAt'>): string {
  const [year, month, day] = businessDayKey(writeOff.markedAt).split('-');
  return `El abono no puede tener una fecha anterior al ${day}/${month}/${year}, el día en que se dio por perdido`;
}

export const isBeforeRecoveryDay = (paymentDate: Date, writeOff: Pick<WriteOffWindow, 'markedAt'>): boolean =>
  paymentDate.getTime() < earliestRecoveryDate(writeOff).getTime();

export interface WriteOffMovement {
  at: Date;
  writtenOff: number;
  recovered: number;
}

export function writeOffMovements(total: number, writeOff: WriteOffWindow, payments: WriteOffPayment[]): WriteOffMovement[] {
  const figures = writeOffFigures(total, writeOff, payments);
  const movements: WriteOffMovement[] = [{ at: writeOff.markedAt, writtenOff: figures.lost, recovered: 0 }];
  for (const payment of payments) {
    if (isRecoveredPayment(payment, writeOff)) movements.push({ at: payment.createdAt, writtenOff: 0, recovered: payment.amount });
  }
  if (writeOff.undoneAt) movements.push({ at: writeOff.undoneAt, writtenOff: 0, recovered: figures.stillLost });
  return movements;
}
