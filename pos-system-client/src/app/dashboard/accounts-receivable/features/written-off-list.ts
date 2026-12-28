import { businessDayKey } from '@pos/core/business-day';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import { shortDay } from '../../accounts-payable/features/accounts-payable';
import { WITHOUT_CUSTOMER } from './accounts-receivable';
import type { WriteOffSubject } from './write-off-dialogs';

export interface WrittenOffRowView {
  kind: 'SALE' | 'OPENING_BALANCE';
  id: string;
  number: string | null;
  customer: { id: string; name: string } | null;
  store: { id: string; name: string };
  dueDate: string | null;
  markedAt: string;
  reason: string;
  markedBy: { id: string; name: string };
  lost: number;
  recovered: number;
  stillLost: number;
}

export interface WrittenOffSummaryView {
  count: number;
  salesCount: number;
  openingBalancesCount: number;
  lost: number;
  recovered: number;
  stillLost: number;
}

type StoreRef = { id: string; name: string };

export const writtenOffCountText = (count: number): string => (count === 1 ? '1 saldo' : `${count} saldos`);

const kindsText = ({ salesCount, openingBalancesCount }: Pick<WrittenOffSummaryView, 'salesCount' | 'openingBalancesCount'>): string | null => {
  if (salesCount === 0 || openingBalancesCount === 0) return null;
  const sales = salesCount === 1 ? '1 venta' : `${salesCount} ventas`;
  const opening = openingBalancesCount === 1 ? '1 saldo inicial' : `${openingBalancesCount} saldos iniciales`;
  return `${sales} y ${opening}`;
};

export function writtenOffCards(summary: WrittenOffSummaryView, store: StoreRef | null) {
  return [
    {
      testId: 'written-off-lost',
      label: 'Saldos perdidos',
      value: formatPurchaseMoney(summary.lost),
      hint: [writtenOffCountText(summary.count), store ? store.name : kindsText(summary)].filter(Boolean).join(' · '),
    },
    {
      testId: 'written-off-recovered',
      label: 'Recuperado',
      value: formatPurchaseMoney(summary.recovered),
      hint: 'Abonos recibidos después de la marca',
    },
    {
      testId: 'written-off-still',
      label: 'Siguen perdidos',
      value: formatPurchaseMoney(summary.stillLost),
      hint: 'No cuentan en lo que te deben',
    },
  ];
}

export const writtenOffDebtLabel = ({ kind, number, store }: Pick<WrittenOffRowView, 'kind' | 'number' | 'store'>): string =>
  `${kind === 'SALE' ? (number ?? 'Venta') : 'Saldo inicial'} · ${store.name}`;

export function writtenOffFooter(shown: number, total: number): { count: string; note: string } {
  const noun = total === 1 ? 'saldo perdido' : 'saldos perdidos';
  return {
    count: shown === total ? `${total} ${noun}` : `${shown} de ${total} ${noun}`,
    note: 'Lo más reciente primero. No suman en el total por cobrar.',
  };
}

export function writtenOffEmpty({
  owner,
  store,
  searching,
}: {
  owner: boolean;
  store: StoreRef | null;
  searching: string | null;
}): { title: string; hint: string } {
  if (searching) return { title: `Ningún saldo perdido coincide con «${searching}»`, hint: 'Revisa el nombre, el documento o el teléfono.' };
  if (!owner) {
    return {
      title: store ? `No hay saldos perdidos en ${store.name}` : 'No hay saldos perdidos',
      hint: 'Solo el propietario puede dar un saldo por perdido.',
    };
  }
  if (store) {
    return {
      title: `No hay saldos perdidos en ${store.name}`,
      hint: 'Prueba con otra tienda o con todas. Para dar uno por perdido, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
    };
  }
  return {
    title: 'No has dado ningún saldo por perdido',
    hint: 'Cuando un cliente no vaya a pagar, ábrelo en su venta o en su cuenta y elige «Dar por perdido».',
  };
}

export const excelWrittenOffToast = (fileName: string): string =>
  `Se descargó ${fileName}: cliente, venta o saldo inicial, fecha, motivo, perdido y recuperado.`;

export const markedDay = (markedAt: string, withYear = false): string => shortDay(businessDayKey(new Date(markedAt)), withYear);

export function writtenOffSaleText({ stillLost, markedAt }: { stillLost: number; markedAt: string }): string {
  if (stillLost === 0) return `Recuperado después de darlo por perdido el ${markedDay(markedAt)}`;
  return `${formatPurchaseMoney(stillLost)} perdidos desde el ${markedDay(markedAt)}`;
}

export function writtenOffSubjectOf(row: WrittenOffRowView): WriteOffSubject {
  const base = { customerName: row.customer?.name ?? WITHOUT_CUSTOMER, balance: row.stillLost, paid: row.recovered };
  return row.kind === 'SALE'
    ? { kind: 'SALE', id: row.id, saleNumber: row.number ?? '', ...base }
    : { kind: 'OPENING_BALANCE', id: row.id, saleNumber: null, ...base };
}

export type ReceivableView = 'loading' | 'error' | 'empty' | 'ready' | 'lost-error';

export function receivableViewOf({
  base,
  hasWrittenOff,
  lostPending,
  lostFailed,
}: {
  base: 'loading' | 'error' | 'empty' | 'ready';
  hasWrittenOff: boolean;
  lostPending: boolean;
  lostFailed: boolean;
}): ReceivableView {
  if (base !== 'empty') return base;
  if (hasWrittenOff) return 'ready';
  if (lostFailed) return 'lost-error';
  return lostPending ? 'loading' : 'empty';
}
