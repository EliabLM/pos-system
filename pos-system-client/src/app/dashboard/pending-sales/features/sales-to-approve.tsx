'use client';

import React, { useState } from 'react';
import { IconCheck, IconX } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import type { PendingSaleView } from '@/actions/pending-sale';
import { useDecidePendingSale, useSalesToApprove } from '@/hooks/usePendingSales';
import { missingLabel } from '@/lib/sale-cart';

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
const when = new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' });

/**
 * The owner's bandeja «Ventas por aprobar» (#327): every sale waiting, with who
 * asked, the store, the products, what is missing now and the total, to approve
 * or reject it. It stays up to date on its own.
 */
export const SalesToApprove = () => {
  const pending = useSalesToApprove();

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h2 className="text-2xl font-semibold">Ventas por aprobar</h2>
        <p className="text-sm text-muted-foreground">
          Al aprobar, la venta se registra en el turno de quien la pidió y se crea una entrada automática por lo que
          falte de stock.
        </p>
      </div>

      {pending.isError && (
        <p role="alert" className="text-sm text-destructive">
          {pending.error.message}
        </p>
      )}
      {pending.isPending && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {pending.data?.length === 0 && <p className="text-sm text-muted-foreground">No hay ventas por aprobar.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        {pending.data?.map((sale) => <PendingSaleToApprove key={sale.id} sale={sale} />)}
      </div>
    </div>
  );
};

function PendingSaleToApprove({ sale }: { sale: PendingSaleView }) {
  const decide = useDecidePendingSale();
  const [confirming, setConfirming] = useState<'approve' | 'reject' | null>(null);
  const shortageOf = new Map(sale.shortages.map((shortage) => [shortage.productId, shortage]));

  return (
    <Card aria-label={`Venta de ${sale.requestedBy.name} por ${money.format(sale.total)}`}>
      <CardHeader>
        <CardTitle className="flex justify-between gap-4 text-base">
          <span>{sale.requestedBy.name}</span>
          <span>{money.format(sale.total)}</span>
        </CardTitle>
        <CardDescription>
          {sale.store.name} · {when.format(new Date(sale.createdAt))} ·{' '}
          {sale.saleStatus === 'PAID' ? 'pagada' : 'a crédito'}
          {sale.customer && ` · ${sale.customer.firstName} ${sale.customer.lastName}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {sale.items.map((item) => {
          const shortage = shortageOf.get(item.productId);
          return (
            <div key={item.id} className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium">{item.product.name}</p>
                <p className="text-muted-foreground">
                  {item.quantity} × {money.format(item.unitPrice)}
                </p>
                {shortage && <p className="text-destructive">{missingLabel(shortage.requested, shortage.available)}</p>}
              </div>
              <span>{money.format(item.subtotal)}</span>
            </div>
          );
        })}
        <div className="space-y-1 border-t pt-3 text-muted-foreground">
          {sale.payments.length === 0 && <p>Sin pagos</p>}
          {sale.payments.map((payment) => (
            <div key={payment.id} className="flex justify-between">
              <span>{payment.paymentMethod.name} (propuesto)</span>
              <span>{money.format(payment.amount)}</span>
            </div>
          ))}
        </div>
        {sale.notes && <p className="text-muted-foreground">{sale.notes}</p>}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        {confirming ? (
          <>
            <p className="mr-auto text-sm">
              {confirming === 'approve' ? '¿Aprobar y registrar la venta?' : '¿Rechazar? No se registra nada.'}
            </p>
            <Button variant="outline" onClick={() => setConfirming(null)} disabled={decide.isPending}>
              Volver
            </Button>
            <Button
              variant={confirming === 'approve' ? 'default' : 'destructive'}
              disabled={decide.isPending}
              onClick={() =>
                decide.mutate({ id: sale.id, decision: confirming }, { onSettled: () => setConfirming(null) })
              }
            >
              {confirming === 'approve' ? 'Sí, aprobar' : 'Sí, rechazar'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={() => setConfirming('reject')}>
              <IconX className="size-4" />
              Rechazar
            </Button>
            <Button onClick={() => setConfirming('approve')}>
              <IconCheck className="size-4" />
              Aprobar
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}
