import type { CustomerOpeningBalance } from '@pos/dto-types';
import { useState } from 'react';
import { Text } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { typedAmount } from '@/features/expenses/format';
import { FormSheet, TextField } from '@/features/purchases/form-sheet';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { useColors } from '@/ui/theme';
import { Banner, Bold, CheckingShiftSheet, NoShiftSheet, ShiftNote } from './abono-parts';
import { paymentTitle } from './figures';
import { abonoAmountError, abonoSubmitLabel, owedHint } from './split-abono';
import {
  rereadAbonos,
  useAddOpeningPayment,
  useDeleteOpeningPayment,
  useUpdateOpeningPayment,
} from './use-accounts-receivable';

type Payment = CustomerOpeningBalance['payments'][number];

const cents = (amount: number) => Math.round(amount * 100);

export const openingSavedText = (saved: Pick<CustomerOpeningBalance, 'balance'>): string =>
  cents(saved.balance) > 0 ? `Abono recibido. Faltan ${purchaseMoney(saved.balance)} de este saldo inicial.` : 'Abono recibido. El saldo inicial quedó pagado.';

export function ReceiveOpeningPaymentSheet({ opening, onClose }: { opening: CustomerOpeningBalance; onClose: () => void }) {
  const colors = useColors();
  const title = `Abono de ${`${opening.customer.firstName} ${opening.customer.lastName}`.trim()}`;
  const shift = useCurrentShift();
  const methods = usePaymentMethods();
  const add = useAddOpeningPayment(opening.id);
  useLeaveWarning(add.locked);
  const [amountText, setAmountText] = useState('');
  const [methodId, setMethodId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [noShift, setNoShift] = useState(false);

  const amount = parseAmount(amountText) ?? Number.NaN;
  const positive = Number.isFinite(amount) && amount > 0;
  const capped = positive && cents(amount) > cents(opening.balance);
  const amountError = abonoAmountError(amount, opening.balance, opening.customer.firstName, null);
  const options = (methods.data ?? []).filter((method) => method.type !== 'CREDIT').map((method) => ({ value: method.id, label: method.name }));
  const selected = methodId ?? methods.data?.find((method) => method.type === 'CASH')?.id ?? options[0]?.value ?? '';

  if (!add.inDoubt) {
    if (shift.data === undefined) {
      return <CheckingShiftSheet title={title} error={shift.error} loading={shift.isFetching} onRetry={() => void shift.refetch()} onClose={onClose} />;
    }
    if (noShift || !shift.data || shift.data.status !== 'OPEN') return <NoShiftSheet title={title} onClose={onClose} />;
  }

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (add.locked) return;
      add.reset();
      set(value);
    };

  const saved = (result: CustomerOpeningBalance) => {
    announce(openingSavedText(result));
    onClose();
  };
  const review = (error: Error) => {
    if (/turno/i.test(error.message) && 'status' in error && error.status === 409) {
      add.forget();
      setNoShift(true);
    }
  };

  function save() {
    setSubmitted(true);
    if (add.locked || !positive || amountError || selected === '') return;
    add.mutate({ paymentMethodId: selected, amount }, { onSuccess: saved, onError: review });
  }

  const emptyError = submitted && Number.isNaN(amount) ? 'Escribe el monto que entregó.' : null;
  const shownError = add.inDoubt ? null : (emptyError ?? (amountError && (submitted || capped) ? amountError : null));

  return (
    <FormSheet title={title} locked={add.locked} onClose={onClose}>
      {add.inDoubt && (
        <Banner tone="warning">
          <Bold>No sabemos si el abono quedó.</Bold> Se cortó la conexión. Guardamos el intento: al reintentar, si ya había quedado, no se
          cobra dos veces.
        </Banner>
      )}
      <TextField
        label="Monto que entregó"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!add.locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={shownError}
        hint={owedHint(opening.customer.firstName, opening.balance, null)}
      />
      <SelectField
        label="Medio de pago"
        required
        placeholder="Escoge el medio de pago"
        value={selected}
        onChange={edit(setMethodId)}
        disabled={add.locked}
        options={options}
      />
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>Crédito no aplica para abonos.</Text>
      {shift.data && <ShiftNote shift={shift.data} />}
      {add.isError && !add.inDoubt && !noShift && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(add.error)}
        </Text>
      )}
      {add.inDoubt ? (
        <InDoubt
          write={add}
          explained
          review="el saldo inicial"
          reread={rereadAbonos}
          onRetry={() => add.retry({ onSuccess: saved, onError: review })}
          onDiscarded={onClose}
        />
      ) : (
        <Button
          title={add.isPending ? 'Guardando...' : abonoSubmitLabel(shownError || !positive ? Number.NaN : amount, false)}
          loading={add.isPending}
          disabled={capped}
          onPress={save}
        />
      )}
    </FormSheet>
  );
}

export function EditOpeningPaymentSheet({ opening, payment, onClose }: { opening: CustomerOpeningBalance; payment: Payment; onClose: () => void }) {
  const colors = useColors();
  const update = useUpdateOpeningPayment(opening.id, payment.id);
  useLeaveWarning(update.locked);
  const [amountText, setAmountText] = useState(typedAmount.format(payment.amount));
  const [reference, setReference] = useState(payment.reference ?? '');
  const [notes, setNotes] = useState(payment.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const available = opening.balance + payment.amount;
  const amount = parseAmount(amountText);
  const amountError = !amount ? 'Escribe un monto mayor que cero.' : cents(amount) > cents(available) ? `No puede pasar de ${purchaseMoney(available)}.` : null;

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (update.locked) return;
      update.reset();
      set(value);
    };

  const done = () => {
    announce('Abono actualizado');
    onClose();
  };

  function save() {
    setSubmitted(true);
    if (update.locked || amountError || !amount) return;
    const changes = {
      ...(amount === payment.amount ? {} : { amount }),
      ...(reference.trim() === (payment.reference ?? '') ? {} : { reference: reference.trim() || null }),
      ...(notes.trim() === (payment.notes ?? '') ? {} : { notes: notes.trim() || null }),
    };
    if (Object.keys(changes).length === 0) return onClose();
    update.mutate(changes, { onSuccess: done });
  }

  return (
    <FormSheet title="Corregir abono" locked={update.locked} onClose={onClose}>
      <TextField
        label="Monto"
        required
        keyboardType="decimal-pad"
        editable={!update.locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={submitted ? amountError : null}
        hint={`Puede llegar hasta ${purchaseMoney(available)}.`}
      />
      <Text style={{ color: colors.textMuted }}>
        {paymentTitle(payment)}. El medio de pago no se cambia: si quedó mal, elimina el abono y regístralo de nuevo.
      </Text>
      <TextField label="Referencia (opcional)" maxLength={255} editable={!update.locked} value={reference} onChangeText={edit(setReference)} error={null} />
      <TextField label="Nota (opcional)" maxLength={500} editable={!update.locked} value={notes} onChangeText={edit(setNotes)} error={null} />
      {update.isError && !update.inDoubt && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(update.error)}
        </Text>
      )}
      {update.inDoubt ? (
        <InDoubt write={update} review="el saldo inicial" reread={rereadAbonos} onRetry={() => update.retry({ onSuccess: done })} onDiscarded={onClose} />
      ) : (
        <Button title="Guardar cambios" loading={update.isPending} onPress={save} />
      )}
    </FormSheet>
  );
}

export function DeleteOpeningPaymentSheet({ opening, payment, onClose }: { opening: CustomerOpeningBalance; payment: Payment; onClose: () => void }) {
  const colors = useColors();
  const remove = useDeleteOpeningPayment(opening.id);
  useLeaveWarning(remove.locked);
  const done = () => {
    onClose();
    announce('Abono eliminado');
  };

  return (
    <FormSheet title="¿Eliminar este abono?" locked={remove.locked} onClose={onClose}>
      <Text style={{ color: colors.text }}>
        {paymentTitle(payment)} · {purchaseMoney(payment.amount)}
      </Text>
      <Text style={{ color: colors.textMuted }}>
        El saldo inicial vuelve a faltar {purchaseMoney(opening.balance + payment.amount)}. El borrado queda en la Bitácora con tu nombre.
      </Text>
      {remove.isError && !remove.inDoubt && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(remove.error)}
        </Text>
      )}
      {remove.inDoubt ? (
        <InDoubt write={remove} review="el saldo inicial" reread={rereadAbonos} onRetry={() => remove.retry({ onSuccess: done })} onDiscarded={onClose} />
      ) : (
        <>
          <Button title="Eliminar" variant="destructive" loading={remove.isPending} onPress={() => remove.mutate(payment.id, { onSuccess: done })} />
          {!remove.isPending && <Button title="No" variant="outline" onPress={onClose} />}
        </>
      )}
    </FormSheet>
  );
}
