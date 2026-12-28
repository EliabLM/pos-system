'use client';

import React from 'react';
import { IconCheck, IconInfoCircle, IconRefresh } from '@tabler/icons-react';
import { NumericFormat } from 'react-number-format';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { overdueCountsText, type OverdueSummary } from './overdue-summary';
import type { OverdueCardState } from './overdue-card-state';

const EXPLANATION =
  'Suma lo que falta por pagar de todas las ventas vencidas con estos filtros, no solo las de esta página. Es la misma cifra del aviso por correo.';

export const OverdueReceivable = ({
  summary,
  state,
  onRetry,
  retrying,
  storeName,
  ownStore,
}: {
  summary: OverdueSummary | null | undefined;
  state: OverdueCardState;
  onRetry: () => void;
  retrying: boolean;
  storeName?: string;
  ownStore: boolean;
}) => {
  const loading = state === 'loading';
  if (state === 'error-list-ok' || state === 'error-with-list-failed') {
    return (
      <div
        role="status"
        className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="flex items-center gap-2 text-sm">
          <IconInfoCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {state === 'error-list-ok'
            ? 'No se pudo calcular el total vencido. La lista sí está al día.'
            : 'No se pudo calcular el total vencido ni cargar la lista.'}
        </p>
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying} className="gap-2 self-start sm:self-auto">
          <IconRefresh className="size-4" />
          Reintentar
        </Button>
      </div>
    );
  }

  if (state === 'empty') {
    return (
      <p role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
        <IconCheck className="size-4 shrink-0" aria-hidden />
        <span>
          <strong className="font-semibold">Nada vencido por cobrar</strong>{' '}
          <span className="text-muted-foreground">con estos filtros.</span>
        </span>
      </p>
    );
  }

  const title = ownStore && storeName ? `Vencido por cobrar en ${storeName}` : 'Vencido por cobrar';

  return (
    <section
      aria-label="Vencido por cobrar"
      aria-busy={loading}
      className="mb-4 flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 md:flex-row md:items-center md:justify-between md:gap-8"
    >
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-destructive">{title}</h3>
        {loading || !summary ? (
          <div className="mt-2 space-y-2">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
        ) : (
          <>
            <NumericFormat
              value={summary.total}
              prefix="$ "
              thousandSeparator="."
              decimalSeparator=","
              displayType="text"
              className="block text-3xl font-bold text-destructive"
              data-testid="overdue-total"
            />
            <p className="text-sm text-destructive/90" data-testid="overdue-counts">
              {overdueCountsText(summary, ownStore ? undefined : storeName)}
            </p>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground md:max-w-sm">{EXPLANATION}</p>
    </section>
  );
};
