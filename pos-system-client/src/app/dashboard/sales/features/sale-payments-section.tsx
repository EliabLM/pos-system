'use client';

import { useState } from 'react';
import { NumericFormat } from 'react-number-format';
import { IconCreditCard, IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { toast } from 'sonner';

import type { Sale } from '@pos/dto-types';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useDeleteSalePayment } from '@/hooks/useSalePayments';
import { useMyOpenShift } from '@/hooks/useShifts';
import { useStore } from '@/store';
import { canManageSalePayments } from '@/lib/rbac';
import { SalePaymentFormDialog, type EditablePayment } from './sale-payment-form-dialog';
import { formatBusinessDateTime } from '@/lib/date-utils';
import { recoveryShiftLine, type WriteOffView } from '../../accounts-receivable/features/write-off';

type SectionPayment = Sale['payments'][number];

interface SalePaymentsSectionProps {
  saleId: string;
  saleStatus: string;
  saleTotal: number;
  payments: SectionPayment[];
  saleNumber?: string;
  customerName?: string;
  writeOff?: WriteOffView | null;
}

const money = (value: number) => (
  <NumericFormat
    value={value}
    prefix="$"
    thousandSeparator="."
    decimalSeparator=","
    displayType="text"
  />
);

export function SalePaymentsSection({
  saleId,
  saleStatus,
  saleTotal,
  payments,
  saleNumber = '',
  customerName = 'Sin cliente',
  writeOff = null,
}: SalePaymentsSectionProps) {
  const user = useStore((state) => state.user);
  const role = user?.role || '';
  const canManage = canManageSalePayments(role) && saleStatus !== 'CANCELLED';
  const openShift = useMyOpenShift();
  const deleteMutation = useDeleteSalePayment();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EditablePayment | undefined>();

  const paid = payments
    .filter((payment) => payment.paymentMethod.type !== 'CREDIT')
    .reduce((sum, payment) => sum + payment.amount, 0);
  const balance = Math.max(0, Math.round((saleTotal - paid) * 100) / 100);
  const canReceive = canManage && balance > 0;
  const noShift = openShift.isSuccess && !openShift.data;
  const inClosing = openShift.data?.shift.status === 'CLOSING';

  const openCreate = () => {
    setEditing(undefined);
    setFormOpen(true);
  };
  const openEdit = (payment: SectionPayment) => {
    setEditing({
      id: payment.id,
      amount: payment.amount,
      reference: payment.reference,
      notes: payment.notes,
      paymentMethodName: payment.paymentMethod.name,
    });
    setFormOpen(true);
  };

  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const handleDelete = async (payment: SectionPayment) => {
    try {
      await deleteMutation.mutateAsync({ saleId, paymentId: payment.id });
      toast.success('Abono eliminado');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el abono');
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <section className="space-y-3 sm:space-y-4" aria-label="Abonos y pagos">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base sm:text-lg font-semibold flex items-center gap-2">
          <IconCreditCard
            className="size-4 sm:size-5 text-muted-foreground shrink-0"
            aria-hidden="true"
          />
          Pagos y abonos
        </h3>
        {canReceive && (
          <Button size="sm" onClick={openCreate} disabled={noShift || inClosing}>
            <IconPlus className="size-4" aria-hidden="true" />
            Registrar abono
          </Button>
        )}
      </div>

      {canReceive && noShift && (
        <Alert>
          <AlertDescription>
            Necesitas un turno abierto para registrar abonos. Ábrelo en Turnos.
          </AlertDescription>
        </Alert>
      )}

      {canReceive && inClosing && (
        <Alert>
          <AlertDescription>
            Este turno está en cierre. Termina de cerrarlo en Turnos y abre otro para registrar abonos.
          </AlertDescription>
        </Alert>
      )}

      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Esta venta aún no tiene pagos.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {payments.map((payment) => {
            const lock = payment.lockReason;
            return (
              <li
                key={payment.id}
                className="border rounded-lg p-3 bg-card flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-sm">{payment.paymentMethod.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatBusinessDateTime(payment.paymentDate, 'shortDay')}
                    {payment.reference ? ` · Ref. ${payment.reference}` : ''}
                    {payment.recovered && <span data-testid="recovered-payment"> · recuperado</span>}
                  </p>
                  {canManage && lock && (
                    <p className="text-xs text-muted-foreground">{lock}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-semibold text-sm mr-1">{money(payment.amount)}</span>
                  {canManage && !lock && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Editar abono de ${payment.paymentMethod.name}`}
                        onClick={() => openEdit(payment)}
                      >
                        <IconEdit className="size-4" aria-hidden="true" />
                      </Button>
                      {confirmingId === payment.id ? (
                        <>
                          <Button
                            variant="destructive"
                            size="sm"
                            aria-label="Confirmar eliminación del abono"
                            onClick={() => handleDelete(payment)}
                            disabled={deleteMutation.isPending}
                          >
                            Eliminar
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setConfirmingId(null)}
                          >
                            No
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive"
                          aria-label={`Eliminar abono de ${payment.paymentMethod.name}`}
                          onClick={() => setConfirmingId(payment.id)}
                        >
                          <IconTrash className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2 px-3 sm:px-4 py-2 bg-muted/50 rounded-lg text-sm sm:text-base">
        <p className="font-medium">Total pagado:</p>
        <p className="font-semibold text-right">{money(paid)}</p>
        <p className="font-medium">Saldo pendiente:</p>
        <p className="font-semibold text-right" data-testid="sale-balance">
          {money(balance)}
        </p>
      </div>

      {canManage && (
        <SalePaymentFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          saleId={saleId}
          maxAmount={balance + (editing?.amount ?? 0)}
          payment={editing}
          recovery={
            writeOff && {
              kind: 'SALE',
              title: `Recibir abono de ${saleNumber}`,
              subtitle: customerName,
              writeOff,
              shiftLine: recoveryShiftLine(openShift.data?.shift ?? null),
            }
          }
        />
      )}
    </section>
  );
}
