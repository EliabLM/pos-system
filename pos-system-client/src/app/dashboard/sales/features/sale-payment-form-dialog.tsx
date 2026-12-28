'use client';

import { useState } from 'react';
import { NumericFormat, type NumberFormatValues } from 'react-number-format';
import { moneyInputProps } from '@/lib/money-input';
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
  payment?: EditablePayment;
}

interface PaymentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  maxAmount: number;
  payment?: EditablePayment;
  pending: boolean;
  onCreate: (abono: NewAbono) => Promise<unknown>;
  onUpdate: (paymentId: string, changes: AbonoChanges) => Promise<unknown>;
}

export function SalePaymentFormDialog({ saleId, ...props }: SalePaymentFormDialogProps) {
  const addMutation = useAddSalePayment();
  const updateMutation = useUpdateSalePayment();
  return (
    <PaymentFormDialog
      {...props}
      pending={addMutation.isPending || updateMutation.isPending}
      onCreate={(paymentData) => addMutation.mutateAsync({ saleId, paymentData })}
      onUpdate={(paymentId, updateData) => updateMutation.mutateAsync({ saleId, paymentId, updateData })}
    />
  );
}

export function PaymentFormDialog(props: PaymentFormDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <PaymentForm {...props} />}
    </Dialog>
  );
}

function PaymentForm({
  onOpenChange,
  maxAmount,
  payment,
  pending: isPending,
  onCreate,
  onUpdate,
}: PaymentFormDialogProps) {
  const isEdit = !!payment;
  const methods = useActivePaymentMethods();

  const [amount, setAmount] = useState<number | undefined>(payment?.amount ?? maxAmount);
  const [methodId, setMethodId] = useState('');
  const [reference, setReference] = useState(payment?.reference ?? '');
  const [notes, setNotes] = useState(payment?.notes ?? '');
  const [serverError, setServerError] = useState<string | null>(null);

  const selectableMethods = (methods.data ?? []).filter((m) => m.type !== 'CREDIT');

  const amountError =
    amount === undefined || amount <= 0
      ? 'Ingresa un monto mayor a 0'
      : amount > maxAmount
        ? 'El monto excede el saldo pendiente'
        : null;
  const methodError = !isEdit && !methodId ? 'Selecciona un método de pago' : null;
  const canSubmit = !amountError && !methodError && !isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || amount === undefined) return;
    setServerError(null);
    try {
      if (payment) {
        await onUpdate(payment.id, { amount, reference: reference || null, notes: notes || null });
        toast.success('Abono actualizado');
      } else {
        await onCreate({ paymentMethodId: methodId, amount, reference: reference || null, notes: notes || null });
        toast.success('Abono registrado');
      }
      onOpenChange(false);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'No se pudo guardar el abono');
    }
  };

  return (
    <DialogContent className="sm:max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar abono' : 'Registrar abono'}</DialogTitle>
          <DialogDescription>
            Saldo disponible para abonar:{' '}
            <NumericFormat
              value={maxAmount}
              prefix="$"
              thousandSeparator="."
              decimalSeparator=","
              displayType="text"
            />
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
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
            <Select value={methodId} onValueChange={setMethodId}>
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
            onChange={(e) => setReference(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="abono-notes">Notas (opcional)</Label>
          <Input
            id="abono-notes"
            value={notes}
            maxLength={2000}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!canSubmit}>
            {isPending ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Registrar abono'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
