import { ApiClientError } from '@pos/api-client';
import type { SplitCustomerPayment } from '@pos/dto-types';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { FormSheet, TextField } from '@/features/purchases/form-sheet';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { Banner, Bold, CheckingShiftSheet, NoShiftSheet, ShiftNote } from './abono-parts';
import {
  abonoAllocationOf,
  abonoAmountError,
  abonoFailureOf,
  abonoLineNote,
  abonoLineTitle,
  abonoSavedText,
  abonoSubmitLabel,
  type AbonoLine,
  allocationHint,
  owedHint,
} from './split-abono';
import { rereadAbonos, useCustomerAllocation, useRecordSplitAbono } from './use-accounts-receivable';

interface SplitAbonoSheetProps {
  customer: { id: string; firstName: string; lastName: string };
  balance: number;
  store: { id: string; name: string } | null;
  onClose: () => void;
}

const cents = (amount: number) => Math.round(amount * 100);

export function SplitAbonoSheet({ customer, balance: initialBalance, store, onClose }: SplitAbonoSheetProps) {
  const colors = useColors();
  const title = `Abono de ${`${customer.firstName} ${customer.lastName}`.trim()}`;
  const shift = useCurrentShift();
  const methods = usePaymentMethods();
  const record = useRecordSplitAbono(customer.id);
  useLeaveWarning(record.locked);
  const [amountText, setAmountText] = useState('');
  const [methodId, setMethodId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [changed, setChanged] = useState(false);
  const [noShift, setNoShift] = useState(false);
  const [sent, setSent] = useState<AbonoLine[] | null>(null);

  const amount = parseAmount(amountText) ?? Number.NaN;
  const positive = Number.isFinite(amount) && amount > 0;
  const allocation = useCustomerAllocation(customer.id, positive ? amount : null);
  const balance = allocation.data?.balance ?? initialBalance;
  const preview = positive && allocation.data?.amount === amount ? allocation.data : undefined;
  const previewError = positive && !preview && allocation.isError && !record.inDoubt ? failureOf(allocation.error) : null;
  const capped = positive && cents(amount) > cents(balance);
  const amountError = abonoAmountError(amount, balance, customer.firstName, store);
  const options = (methods.data ?? []).filter((method) => method.type !== 'CREDIT').map((method) => ({ value: method.id, label: method.name }));
  const selected = methodId ?? methods.data?.find((method) => method.type === 'CASH')?.id ?? options[0]?.value ?? '';
  const canSave = positive && !amountError && !!preview && selected !== '' && preview.lines.some((line) => line.amount > 0);
  const waiting = positive && !preview && !previewError;

  const openShift = shift.data;
  if (!record.inDoubt) {
    if (openShift === undefined) {
      return <CheckingShiftSheet title={title} error={shift.error} loading={shift.isFetching} onRetry={() => void shift.refetch()} onClose={onClose} />;
    }
    if (noShift || !openShift || openShift.status !== 'OPEN') return <NoShiftSheet title={title} onClose={onClose} />;
  }
  const lines = record.inDoubt && sent ? sent : (preview?.lines ?? []);

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (record.locked) return;
      record.reset();
      setChanged(false);
      set(value);
    };

  function saved(result: SplitCustomerPayment) {
    announce(abonoSavedText(result, customer.firstName, store));
    onClose();
  }

  async function review(error: Error) {
    const status = error instanceof ApiClientError ? error.status : null;
    const failure = abonoFailureOf(status, error.message);
    if (failure === 'shift') {
      record.forget();
      setNoShift(true);
    } else if (failure === 'changed') {
      await allocation.refetch();
      record.forget();
      setChanged(true);
    }
  }

  function save() {
    setSubmitted(true);
    if (record.locked || !canSave || !preview) return;
    setSent(preview.lines);
    record.mutate(
      { amount, paymentMethodId: selected, allocation: abonoAllocationOf(preview.lines) },
      { onSuccess: saved, onError: (error) => void review(error) },
    );
  }

  const failure = record.isError && !changed && !record.inDoubt ? failureOf(record.error) : null;
  const emptyError = submitted && Number.isNaN(amount) ? 'Escribe el monto que entregó.' : null;
  const shownError = record.inDoubt ? null : (emptyError ?? (amountError && (submitted || capped) ? amountError : null));

  return (
    <FormSheet title={title} locked={record.locked} onClose={onClose}>
      {record.inDoubt && (
        <Banner tone="warning">
          <Bold>No sabemos si el abono quedó.</Bold> Se cortó la conexión. Guardamos el intento: al reintentar, si ya había quedado, no se
          cobra dos veces.
        </Banner>
      )}
      {changed && (
        <Banner tone="danger">
          <Bold>El reparto cambió.</Bold> Alguien registró un abono mientras tanto. No se guardó nada: revisa y confirma.
        </Banner>
      )}
      <TextField
        label="Monto que entregó"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!record.locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={shownError}
        hint={owedHint(customer.firstName, balance, store)}
      />
      <SelectField
        label="Medio de pago"
        required
        placeholder="Escoge el medio de pago"
        value={selected}
        onChange={edit(setMethodId)}
        disabled={record.locked}
        invalid={submitted && selected === ''}
        options={options}
      />
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>Crédito no aplica para abonos.</Text>
      {openShift && <ShiftNote shift={openShift} />}
      <View accessibilityLabel="Así se reparte" style={[styles.allocation, { backgroundColor: colors.page, borderColor: colors.border }]}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.bold, { color: colors.text }]}>
            Así se reparte
          </Text>
          {(allocation.isFetching || waiting) && <ActivityIndicator size="small" color={colors.textMuted} />}
        </View>
        <Text style={[styles.small, { color: colors.textMuted }]}>{allocationHint({ capped: capped && !record.inDoubt, store, lines })}</Text>
        {previewError ? (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              No se pudo calcular el reparto. {previewError}
            </Text>
            <Button title="Reintentar" variant="outline" loading={allocation.isFetching} onPress={() => void allocation.refetch()} />
          </>
        ) : lines.length === 0 ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {waiting ? 'Calculando el reparto…' : 'Escribe el monto para ver cómo se reparte.'}
          </Text>
        ) : (
          lines.map((line) => (
            <View
              key={line.saleId ?? line.openingBalanceId}
              accessible
              accessibilityLabel={`${abonoLineTitle(line)}, ${line.amount > 0 ? `se abona ${purchaseMoney(line.amount)}` : 'no se abona'}, ${abonoLineNote(line)}`}
              style={[styles.line, { borderTopColor: colors.border }]}>
              <View style={styles.grow}>
                <Text style={{ color: colors.text }}>{abonoLineTitle(line)}</Text>
                <Text style={[styles.small, { color: colors.textMuted }]}>{abonoLineNote(line)}</Text>
              </View>
              <Text style={[styles.bold, { color: colors.text }]}>{line.amount > 0 ? purchaseMoney(line.amount) : '—'}</Text>
            </View>
          ))
        )}
      </View>
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {record.inDoubt ? (
        <InDoubt
          write={record}
          explained
          review="las cuentas por cobrar"
          reread={rereadAbonos}
          onRetry={() => record.retry({ onSuccess: saved, onError: (error) => void review(error) })}
          onDiscarded={onClose}
        />
      ) : (
        <Button
          title={record.isPending ? 'Guardando...' : abonoSubmitLabel(shownError || !positive ? Number.NaN : amount, changed)}
          loading={record.isPending}
          disabled={capped}
          onPress={save}
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  allocation: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
  small: { fontSize: 13 },
});
