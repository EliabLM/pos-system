import { unwrap } from '@pos/api-client';
import type { SalesByPaymentMethodReport } from '@pos/dto-types';

import { price } from '@/features/products/format';
import { api } from '@/features/session/app-session';
import { Bars, ReportList, Section, Stat, Stats } from '../blocks';
import { count, percent, sumOf } from '../format';
import { defineReport } from '../report-screen';
import { distributionBars } from './distribution';

type PaymentType = SalesByPaymentMethodReport['data'][number]['paymentType'];

const TYPE_LABELS: Record<PaymentType, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
  CREDIT: 'Crédito',
  CHECK: 'Cheque',
  OTHER: 'Otro',
};

const methods = (total: number) => count(total, 'método', 'métodos');

function Content({ data: { data } }: { data: SalesByPaymentMethodReport }) {
  const total = price.format(sumOf(data, (method) => method.totalAmount));
  return (
    <>
      <Stats>
        <Stat label="Métodos de pago" value={methods(data.length)} />
        <Stat label="Transacciones" value={count(sumOf(data, (method) => method.transactionCount), 'pago', 'pagos')} />
        <Stat label="Monto total" value={total} />
      </Stats>
      <Section title="Distribución por método de pago" description="Porcentaje de ventas por método de pago">
        <Bars
          rows={distributionBars(
            data.map((method) => ({ key: method.paymentMethodId, label: method.paymentMethodName, percentage: method.percentage })),
            (hidden) => `Otros ${methods(hidden)}`,
          )}
        />
      </Section>
      <Section
        title="Detalle de métodos de pago"
        description="Lista completa de métodos de pago con métricas"
        aside={`Total ${total}`}>
        <ReportList
          rows={data.map((method) => ({
            key: method.paymentMethodId,
            title: method.paymentMethodName,
            detail: [
              TYPE_LABELS[method.paymentType],
              count(method.transactionCount, 'transacción', 'transacciones'),
              `Ticket ${price.format(method.averageTicket)}`,
            ].join(' · '),
            value: price.format(method.totalAmount),
            note: percent(method.percentage),
          }))}
        />
      </Section>
    </>
  );
}

export const salesByPaymentMethod = defineReport<SalesByPaymentMethodReport>({
  slug: 'sales-by-payment-method',
  title: 'Ventas por método de pago',
  description: 'Dinero cobrado en el período, según la fecha de cada pago y su método (sin saldos a crédito)',
  read: (query) => unwrap(api.GET('/api/v1/reports/sales/by-payment-method', { params: { query } })),
  excel: (query, signal) =>
    api.GET('/api/v1/reports/sales/by-payment-method/export', { params: { query }, parseAs: 'arrayBuffer', signal }),
  isEmpty: ({ data }) => data.length === 0,
  Content,
});
