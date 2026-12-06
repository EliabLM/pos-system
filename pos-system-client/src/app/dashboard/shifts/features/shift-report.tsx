'use client';

import React from 'react';
import { IconReceipt } from '@tabler/icons-react';

import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import type { ShiftReport } from '@/hooks/useShifts';
import { dateTime, money } from './shift-format';

/** Full close report (#77, #82): base, movements, payments, arqueo, note, sales and forced mark. */
export const ShiftReportView = ({ report }: { report: ShiftReport }) => {
  const shift = report.shift;
  const difference = shift.difference ?? 0;
  const differenceLabel = difference === 0 ? 'Cuadra' : difference > 0 ? 'Sobrante' : 'Faltante';

  return (
    <div className="flex flex-col gap-4" data-testid="shift-report">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">
            {shift.cashRegister.name} · {shift.cashRegister.store.name}
          </p>
          <p className="text-muted-foreground text-xs">
            Responsable: {shift.openedBy.name} · Abierto {dateTime(shift.openedAt)}
          </p>
        </div>
        {shift.forced && (
          <Badge variant="destructive">Cierre forzado por {shift.closedBy?.name ?? 'el propietario'}</Badge>
        )}
        <Badge variant={difference === 0 ? 'secondary' : 'destructive'}>
          {differenceLabel}: {money(Math.abs(difference))}
        </Badge>
      </div>

      <Separator />

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Base</dt>
          <dd className="font-medium">{money(shift.base)}</dd>
        </div>
        {shift.baseDifference !== null && Number(shift.baseDifference) !== 0 && (
          <div className="col-span-2" data-testid="shift-report-base-difference">
            <dt className="text-muted-foreground">Diferencia con el cierre anterior</dt>
            <dd className="font-medium">
              {money(Number(shift.baseDifference))} (el cierre anterior dejó {money(shift.proposedBase)})
            </dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Efectivo esperado</dt>
          <dd className="font-medium">{money(shift.expectedCash)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Contado</dt>
          <dd className="font-medium">{money(shift.countedCash)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Descuadre</dt>
          <dd className="font-medium">{money(difference)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Número de ventas</dt>
          <dd className="font-medium">{report.salesCount}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cierre</dt>
          <dd className="font-medium">{dateTime(shift.closedAt)}</dd>
        </div>
      </dl>

      <div>
        <p className="mb-2 flex items-center gap-2 text-sm font-medium">
          <IconReceipt className="size-4" />
          Cobros por medio de pago
        </p>
        {report.paymentTotals.length === 0 ? (
          <p className="text-muted-foreground text-sm">Sin cobros en este turno.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {report.paymentTotals.map((payment) => (
              <li key={payment.paymentMethodId} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  {payment.name}
                  <Badge variant="outline">{payment.type === 'CASH' ? 'Efectivo' : 'Informativo'}</Badge>
                </span>
                <span className="font-medium">{money(payment.total)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Retiros, ingresos y devoluciones</p>
        {report.movements.length === 0 ? (
          <p className="text-muted-foreground text-sm">Sin retiros, ingresos ni devoluciones en este turno.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {report.movements.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Badge variant={entry.type !== 'DEPOSIT' ? 'destructive' : 'secondary'}>
                    {entry.type === 'DEPOSIT' ? 'Ingreso' : entry.type === 'REFUND' ? 'Devolución' : 'Retiro'}
                  </Badge>
                  <span>{entry.reason}</span>
                  <span className="text-muted-foreground text-xs">{entry.createdBy.name}</span>
                </span>
                <span className="font-medium">
                  {entry.type !== 'DEPOSIT' ? '−' : '+'}
                  {money(entry.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Ventas anuladas</p>
        {report.cancelledSales.length === 0 ? (
          <p className="text-muted-foreground text-sm">Sin ventas anuladas en este turno.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {report.cancelledSales.map((sale) => (
              <li key={sale.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span>{sale.saleNumber}</span>
                  {sale.afterClose && <Badge variant="outline">Anulada después del cierre</Badge>}
                </span>
                <span className="font-medium">{money(sale.total)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="text-muted-foreground text-xs uppercase">Nota del cierre</p>
        <p className="text-sm">{shift.closingNote || 'Sin nota'}</p>
      </div>
    </div>
  );
};
