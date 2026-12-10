'use client';

import React, { useState } from 'react';
import { IconClockHour4, IconEye } from '@tabler/icons-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { PendingSaleView } from '@/actions/pending-sale';
import { usePendingSales, useWithdrawPendingSale } from '@/hooks/usePendingSales';
import { missingLabel } from '@/lib/sale-cart';
import { isAdmin } from '@/lib/rbac';
import { useStore } from '@/store';
import { pendingStatusLabel } from './pending-sale-status';

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
const when = new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' });

const BADGE: Record<PendingSaleView['status'], 'default' | 'secondary' | 'destructive' | 'outline'> = {
  PENDING: 'default',
  APPROVED: 'secondary',
  REJECTED: 'destructive',
  CANCELLED: 'outline',
};

const productsOf = (pending: PendingSaleView) =>
  pending.items.map((item) => `${item.quantity} ${item.product.name}`).join(', ');

/**
 * The administrator's ventas pendientes de aprobación (#326), above its sales:
 * their status and, while they wait, the button to withdraw them. The owner's
 * inbox is another screen (#327); with none, nothing shows.
 */
export const PendingSalesCard = () => {
  const user = useStore((state) => state.user);
  const admin = isAdmin(user?.role ?? '');
  const pending = usePendingSales(admin);
  const [shown, setShown] = useState<PendingSaleView | null>(null);

  if (!admin || !pending.data || pending.data.length === 0) return null;

  return (
    <Card className="mx-4 mt-4 md:mx-6" aria-label="Ventas pendientes de aprobación">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IconClockHour4 className="size-5" />
          Ventas pendientes de aprobación
        </CardTitle>
        <CardDescription>
          No se cobra ni se entrega nada hasta que el propietario las apruebe.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Enviada</TableHead>
              <TableHead>Productos</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pending.data.map((item) => (
              <TableRow key={item.id}>
                <TableCell>{when.format(new Date(item.createdAt))}</TableCell>
                <TableCell className="max-w-xs truncate">{productsOf(item)}</TableCell>
                <TableCell className="text-right">{money.format(item.total)}</TableCell>
                <TableCell>
                  <Badge variant={BADGE[item.status]}>{pendingStatusLabel(item.status)}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => setShown(item)}>
                    <IconEye className="size-4" />
                    Ver
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <PendingSaleDialog
        // The list refreshes on its own: the dialog shows the latest of the sale it opened.
        pending={shown && (pending.data.find((item) => item.id === shown.id) ?? shown)}
        onClose={() => setShown(null)}
      />
    </Card>
  );
};

function PendingSaleDialog({ pending, onClose }: { pending: PendingSaleView | null; onClose: () => void }) {
  const withdraw = useWithdrawPendingSale();
  const [confirming, setConfirming] = useState(false);
  const shortageOf = new Map(pending?.shortages.map((shortage) => [shortage.productId, shortage]));

  const close = () => {
    setConfirming(false);
    onClose();
  };

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && close()}>
      {pending && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Venta pendiente de aprobación</DialogTitle>
            <DialogDescription>
              {pendingStatusLabel(pending.status)} · enviada el {when.format(new Date(pending.createdAt))} ·{' '}
              {pending.saleStatus === 'PAID' ? 'pagada' : 'a crédito'}
            </DialogDescription>
          </DialogHeader>

          {pending.reason && <p className="text-sm text-muted-foreground">{pending.reason}</p>}

          <div className="space-y-2">
            {pending.items.map((item) => {
              const shortage = shortageOf.get(item.productId);
              return (
                <div key={item.id} className="flex items-start justify-between gap-4 text-sm">
                  <div>
                    <p className="font-medium">{item.product.name}</p>
                    <p className="text-muted-foreground">
                      {item.quantity} × {money.format(item.unitPrice)}
                    </p>
                    {shortage && (
                      <p className="text-destructive">{missingLabel(shortage.requested, shortage.available)}</p>
                    )}
                  </div>
                  <span>{money.format(item.subtotal)}</span>
                </div>
              );
            })}
          </div>

          <div className="space-y-1 border-t pt-3 text-sm">
            {pending.payments.map((payment) => (
              <div key={payment.id} className="flex justify-between text-muted-foreground">
                <span>{payment.paymentMethod.name} (propuesto)</span>
                <span>{money.format(payment.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between font-semibold">
              <span>Total</span>
              <span>{money.format(pending.total)}</span>
            </div>
          </div>

          {pending.status === 'PENDING' && (
            <DialogFooter>
              {confirming ? (
                <>
                  <Button variant="outline" onClick={() => setConfirming(false)} disabled={withdraw.isPending}>
                    No retirar
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={withdraw.isPending}
                    onClick={() => withdraw.mutate(pending.id, { onSuccess: close })}
                  >
                    {withdraw.isPending ? 'Retirando…' : 'Sí, retirar'}
                  </Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setConfirming(true)}>
                  Retirar solicitud
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
