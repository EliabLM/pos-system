'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { IconAlertTriangle, IconClock, IconInfoCircle, IconLoader2, IconRefresh } from '@tabler/icons-react';
import { NumericFormat, type NumberFormatValues } from 'react-number-format';
import { moneyInputProps, moneyInputValue } from '@/lib/money-input';
import { toast } from 'sonner';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useActivePaymentMethods } from '@/hooks/usePaymentMethods';
import { useAddSalePayment, useUpdateSalePayment } from '@/hooks/useSalePayments';
import { ApiClientError } from '@pos/api-client';
import { abonoFailureOf, bodyToSend, frozenAfter } from '../../accounts-receivable/features/split-abono';
import { abonoAttemptOf, canCloseAbonoDialog, discardAfterReread, type AbonoAttempt } from './abono-attempt';
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments';
import {
  lostWhenSent,
  recoveryNotice,
  recoveryOverMax,
  recoveryToast,
  type WriteOffTarget,
  type WriteOffView,
} from '../../accounts-receivable/features/write-off';

export interface RecoveryContext {
  kind: WriteOffTarget['kind'];
  title: string;
  subtitle: string;
  writeOff: WriteOffView;
  shiftLine: string | null;
}

export interface EditablePayment {
  id: string;
  amount: number;
  reference: string | null;
  notes: string | null;
  paymentMethodName: string;
}

export interface NewAbono {
  paymentMethodId: string;
  amount: number;
  reference: string | null;
  notes: string | null;
}

export interface AbonoChanges {
  amount: number;
  reference: string | null;
  notes: string | null;
}

interface SalePaymentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saleId: string;
  maxAmount: number;
  overMaxMessage?: string;
  maxLabel?: string;
  payment?: EditablePayment;
  recovery?: RecoveryContext | null;
}

interface PaymentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  maxAmount: number;
  overMaxMessage?: string;
  maxLabel?: string;
  payment?: EditablePayment;
  recovery?: RecoveryContext | null;
  pending: boolean;
  onCreate: (abono: NewAbono) => Promise<unknown>;
  onUpdate: (paymentId: string, changes: AbonoChanges) => Promise<unknown>;
  onReread: () => Promise<unknown>;
  onForget: () => void;
}

export function SalePaymentFormDialog({ saleId, ...props }: SalePaymentFormDialogProps) {
  const queryClient = useQueryClient();
  const addMutation = useAddSalePayment();
  const updateMutation = useUpdateSalePayment();
  return (
    <PaymentFormDialog
      {...props}
      onReread={() => queryClient.refetchQueries({ queryKey: ['sale', saleId] }, { throwOnError: true })}
      onForget={() => {
        addMutation.forget();
        updateMutation.forget();
      }}
      pending={addMutation.isPending || updateMutation.isPending}
      onCreate={(paymentData) => addMutation.mutateAsync({ saleId, paymentData })}
      onUpdate={(paymentId, updateData) => updateMutation.mutateAsync({ saleId, paymentId, updateData })}
    />
  );
}

export function PaymentFormDialog(props: PaymentFormDialogProps) {
  const [busy, setBusy] = useState({ frozen: false, pending: false });
  const closing = (next: boolean) => {
    if (!next && !canCloseAbonoDialog(busy)) return;
    props.onOpenChange(next);
  };
  return (
    <Dialog open={props.open} onOpenChange={closing}>
      {props.open && <PaymentForm {...props} onBusyChange={setBusy} />}
    </Dialog>
  );
}

function PaymentForm({
  onOpenChange,
  maxAmount,
  overMaxMessage = 'El monto excede el saldo pendiente',
  maxLabel = 'Saldo disponible para abonar:',
  payment,
  recovery: recoveryContext = null,
  pending: isPending,
  onCreate,
  onUpdate,
  onReread,
  onForget,
  onBusyChange,
}: PaymentFormDialogProps & { onBusyChange: (busy: { frozen: boolean; pending: boolean }) => void }) {
  const isEdit = !!payment;
  const recovery = isEdit ? null : recoveryContext;
  const methods = useActivePaymentMethods();

  const [amount, setAmount] = useState<number | undefined>(payment?.amount ?? maxAmount);
  const [methodId, setMethodId] = useState('');
  const [reference, setReference] = useState(payment?.reference ?? '');
  const [notes, setNotes] = useState(payment?.notes ?? '');
  const [serverError, setServerError] = useState<string | null>(null);
  const [frozen, setFrozen] = useState<AbonoAttempt | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [lostAtAttempt, setLostAtAttempt] = useState<number | null>(null);

  const selectableMethods = (methods.data ?? []).filter((m) => m.type !== 'CREDIT');

  const amountError = frozen
    ? null
    : amount === undefined || amount <= 0
      ? 'Ingresa un monto mayor a 0'
      : amount > maxAmount
        ? recovery
          ? recoveryOverMax(maxAmount)
          : overMaxMessage
        : null;
  const methodError = !isEdit && !methodId ? 'Selecciona un método de pago' : null;
  const canSubmit = !amountError && !methodError && !isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    const fresh = canSubmit ? abonoAttemptOf(payment, { methodId, amount, reference, notes }) : null;
    const attempt = bodyToSend(frozen, fresh);
    if (!attempt) return;
    const stillLost = recovery ? lostWhenSent(frozen ? lostAtAttempt : null, recovery.writeOff.stillLost) : 0;
    setLostAtAttempt(stillLost);
    setServerError(null);
    try {
      if (attempt.kind === 'update') {
        await onUpdate(attempt.paymentId, attempt.changes);
        toast.success('Abono actualizado');
      } else {
        await onCreate(attempt.abono);
        toast.success(
          recovery
            ? recoveryToast({ kind: recovery.kind, amount: attempt.abono.amount, stillLost })
            : 'Abono registrado',
        );
      }
      setFrozen(null);
      setLostAtAttempt(null);
      onOpenChange(false);
    } catch (error) {
      const status = error instanceof ApiClientError ? error.status : null;
      const detail = error instanceof ApiClientError ? (error.problem.detail ?? '') : '';
      setFrozen(frozenAfter(abonoFailureOf(status, detail, frozen !== null), attempt));
      setServerError(error instanceof Error ? error.message : 'No se pudo guardar el abono');
    }
  };

  const discardAttempt = async () => {
    setDiscarding(true);
    const discarded = await discardAfterReread(onReread, onForget);
    setDiscarding(false);
    if (discarded) {
      setFrozen(null);
      setLostAtAttempt(null);
      setServerError(null);
    } else {
      setServerError('No pudimos revisar si el abono quedó. Revisa tu conexión y vuelve a intentar descartarlo.');
    }
  };
  useEffect(() => {
    onBusyChange({ frozen: frozen !== null, pending: isPending || discarding });
    return () => onBusyChange({ frozen: false, pending: false });
  }, [frozen, isPending, discarding, onBusyChange]);
  const locked = isPending || discarding || frozen !== null;

  if (recovery) {
    const notice = recoveryNotice(recovery.writeOff);
    return (
      <DialogContent className="sm:max-w-xl" data-testid="recovery-dialog">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{recovery.title}</DialogTitle>
            <DialogDescription>{recovery.subtitle}</DialogDescription>
          </DialogHeader>

          <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm" data-testid="recovery-notice">
            <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {notice.lead} <strong>{notice.strong}</strong>
              {notice.tail}
            </span>
          </p>

          {frozen ? (
            <Alert variant="destructive" role="alert" data-testid="abono-attempt-frozen">
              <IconAlertTriangle className="size-4" aria-hidden="true" />
              <AlertDescription>
                <p>
                  <strong>No se pudo confirmar el abono.</strong> Revisa tu conexión y vuelve a intentarlo: si ya había
                  quedado, no se cobra dos veces. Para cambiar el monto, descarta este intento.
                </p>
                {serverError && <p className="mt-2">{serverError}</p>}
              </AlertDescription>
            </Alert>
          ) : (
            serverError && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            )
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="abono-amount">
                Monto que entregó <span className="text-destructive">*</span>
              </Label>
              <NumericFormat
                id="abono-amount"
                value={moneyInputValue(amount)}
                onValueChange={(values: NumberFormatValues) => setAmount(values.floatValue)}
                customInput={Input}
                prefix="$ "
                {...moneyInputProps}
                decimalScale={2}
                placeholder="$ 0"
                aria-invalid={!!amountError}
                aria-describedby="abono-amount-help"
                disabled={locked}
              />
              <p id="abono-amount-help" className={amountError ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}>
                {amountError ?? `Hasta ${formatPurchaseMoney(maxAmount)}`}
              </p>
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="abono-method">
                Medio de pago <span className="text-destructive">*</span>
              </Label>
              <Select value={methodId} onValueChange={setMethodId} disabled={locked}>
                <SelectTrigger id="abono-method" className="w-full">
                  <SelectValue placeholder="Selecciona un método" />
                </SelectTrigger>
                <SelectContent>
                  {selectableMethods.map((method) => (
                    <SelectItem key={method.id} value={method.id}>
                      {method.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-sm">Crédito no aplica para abonos.</p>
            </div>
          </div>

          {recovery.shiftLine && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm" data-testid="recovery-shift">
              <IconClock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{recovery.shiftLine}</span>
            </p>
          )}

          <DialogFooter className="gap-2">
            {frozen ? (
              <Button type="button" variant="outline" disabled={isPending || discarding} onClick={() => void discardAttempt()}>
                {discarding ? 'Revisando...' : 'Descartar intento'}
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
            )}
            <Button type="submit" disabled={isPending || discarding || (!frozen && !canSubmit)}>
              {isPending ? (
                <>
                  <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                  Guardando...
                </>
              ) : frozen ? (
                <>
                  <IconRefresh className="size-4" aria-hidden="true" />
                  Reintentar
                </>
              ) : amountError ? (
                'Recibir abono'
              ) : (
                `Recibir ${formatPurchaseMoney(amount ?? 0)}`
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="sm:max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar abono' : 'Registrar abono'}</DialogTitle>
          <DialogDescription>
            {maxLabel}{' '}
            <NumericFormat
              value={maxAmount}
              prefix="$"
              thousandSeparator="."
              decimalSeparator=","
              displayType="text"
            />
          </DialogDescription>
        </DialogHeader>

        {frozen ? (
          <Alert variant="destructive" role="alert" data-testid="abono-attempt-frozen">
            <IconAlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>
              <p>
                <strong>No se pudo confirmar el abono.</strong> Revisa tu conexión y vuelve a intentarlo: si ya había
                quedado, no se cobra dos veces. Para cambiar el monto o la referencia, descarta este intento.
              </p>
              {serverError && <p className="mt-2">{serverError}</p>}
            </AlertDescription>
          </Alert>
        ) : (
          serverError && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          )
        )}

        <div className="space-y-2">
          <Label htmlFor="abono-amount">Monto</Label>
          <NumericFormat
            id="abono-amount"
            value={amount ?? ''}
            onValueChange={(values: NumberFormatValues) => setAmount(values.floatValue)}
            customInput={Input}
            prefix="$"
            {...moneyInputProps}
            decimalScale={2}
            placeholder="$0"
            aria-invalid={!!amountError}
            disabled={locked}
          />
          {amountError && <p className="text-destructive text-sm">{amountError}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="abono-method">Método de pago</Label>
          {isEdit ? (
            <p id="abono-method" className="text-sm font-medium">
              {payment.paymentMethodName}
            </p>
          ) : (
            <Select value={methodId} onValueChange={setMethodId} disabled={locked}>
              <SelectTrigger id="abono-method" className="w-full">
                <SelectValue placeholder="Selecciona un método" />
              </SelectTrigger>
              <SelectContent>
                {selectableMethods.map((method) => (
                  <SelectItem key={method.id} value={method.id}>
                    {method.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="abono-reference">Referencia (opcional)</Label>
          <Input
            id="abono-reference"
            value={reference}
            maxLength={255}
            disabled={locked}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="abono-notes">Notas (opcional)</Label>
          <Input
            id="abono-notes"
            value={notes}
            maxLength={2000}
            disabled={locked}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <DialogFooter>
          {frozen ? (
            <Button type="button" variant="outline" disabled={isPending || discarding} onClick={() => void discardAttempt()}>
              {discarding ? 'Revisando...' : 'Descartar intento'}
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          )}
          <Button type="submit" disabled={isPending || discarding || (!frozen && !canSubmit)}>
            {isPending ? (
              <>
                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                Guardando...
              </>
            ) : frozen ? (
              <>
                <IconRefresh className="size-4" aria-hidden="true" />
                Reintentar
              </>
            ) : isEdit ? (
              'Guardar cambios'
            ) : (
              'Registrar abono'
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
