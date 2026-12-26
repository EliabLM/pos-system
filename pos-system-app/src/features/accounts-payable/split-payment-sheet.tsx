import { ApiClientError } from '@pos/api-client';
import type { PaymentAllocation, SplitSupplierPayment } from '@pos/dto-types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { typedAmount, typedDay } from '@/features/expenses/format';
import { Aside, FormSheet, TextField } from '@/features/purchases/form-sheet';
import { ReceiptField, ReceiptTile } from '@/features/purchases/receipt-field';
import { failedUploadText } from '@/features/purchases/receipt-photos';
import { useReceiptPhotos, useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { paymentErrors, purchaseMoney } from '@/features/purchases/purchase-payments';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { allocationNote, allocationTitle, balanceChanged, conflictAmount, splitSavedText } from './figures';
import { rereadPayables, usePaymentAllocation, useRecordSplitPayment } from './use-accounts-payable';

interface SplitPaymentSheetProps {
  supplier: { id: string; name: string };
  balance: number;
  refreshBalance: () => Promise<number | undefined>;
  onClose: () => void;
}

const OVER_BALANCE = /^(El pago supera|No le debes)/;

export function SplitPaymentSheet({ supplier, balance: initialBalance, refreshBalance, onClose }: SplitPaymentSheetProps) {
  const colors = useColors();
  const today = dayKey(new Date());
  const methods = usePaymentMethods();
  const record = useRecordSplitPayment(supplier.id);
  const photos = useReceiptPhotos();
  const withReceipts = useReceiptsEnabled();
  const [saved, setSaved] = useState<{ text: string; amount: number; targets: { purchaseId: string; paymentId: string }[] } | null>(null);
  const locked = record.locked || photos.uploading;
  useLeaveWarning(locked);

  const [balance, setBalance] = useState(initialBalance);
  const [amountText, setAmountText] = useState('');
  const [dateText, setDateText] = useState(typedDay(today));
  const [methodId, setMethodId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [changed, setChanged] = useState(false);

  const amount = parseAmount(amountText) ?? NaN;
  const date = parseDay(dateText) ?? '';
  const errors = paymentErrors({ amount, paymentDate: date, paymentMethodId: methodId }, balance, today);
  if (!date && dateText.trim()) errors.paymentDate = 'Escribe la fecha como DD/MM/AAAA.';
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);
  const ready = errors.amount === null && errors.paymentDate === null;
  const allocation = usePaymentAllocation(supplier.id, ready ? amount : null, ready ? date : null);
  const preview: PaymentAllocation | undefined =
    ready && allocation.data?.amount === amount && allocation.data.paymentDate === date ? allocation.data : undefined;
  const previewError = ready && allocation.isError ? failureOf(allocation.error) : null;
  const waiting = ready && !preview && !previewError;

  const options = (methods.data ?? [])
    .filter((method) => method.type !== 'CREDIT')
    .map((method) => ({ value: method.id, label: method.name }));
  const cash = (methods.data ?? []).find((method) => method.id === methodId)?.type === 'CASH';

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (locked) return;
      record.reset();
      set(value);
    };

  async function uploadPhotos(done: NonNullable<typeof saved>) {
    if ((await photos.send(done.targets, photos.unsent)) > 0) return;
    announce(done.text);
    onClose();
  }

  async function onSaved(result: SplitSupplierPayment) {
    const text = splitSavedText(result);
    if (!withReceipts || photos.count === 0) {
      announce(text);
      onClose();
      return;
    }
    const done = {
      text,
      amount: result.amount,
      targets: result.payments.map((payment) => ({ purchaseId: payment.purchaseId, paymentId: payment.id })),
    };
    setSaved(done);
    await uploadPhotos(done);
  }

  function retry() {
    record.retry({ onSuccess: onSaved, onError: (error) => void review(error) });
  }

  function save() {
    setSubmitted(true);
    if (locked || Object.values(errors).some(Boolean) || !preview) return;
    record.mutate(
      {
        amount,
        paymentDate: date,
        paymentMethodId: methodId,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        allocation: preview.lines.map((line) => ({ purchaseId: line.purchaseId, amount: line.amount })),
      },
      { onSuccess: onSaved, onError: (error) => void review(error) },
    );
  }

  async function review(error: Error) {
    if (!(error instanceof ApiClientError) || (error.status !== 409 && error.status !== 422)) return;
    const exceeds = OVER_BALANCE.test(error.message);
    const fresh = error.status === 409 || exceeds ? await refreshBalance() : undefined;
    if (error.status !== 409 && !balanceChanged(balance, fresh)) return;
    if (fresh !== undefined) {
      setBalance(fresh);
      setAmountText(typedAmount.format(conflictAmount(amount, fresh)));
    }
    await allocation.refetch();
    record.forget();
    setChanged(true);
  }

  const overBalance = previewError !== null && allocation.error instanceof ApiClientError && allocation.error.status === 422 && OVER_BALANCE.test(allocation.error.message);

  useEffect(() => {
    if (!overBalance) return;
    void refreshBalance().then((fresh) => {
      if (fresh === undefined || !balanceChanged(balance, fresh)) return;
      setBalance(fresh);
      setAmountText(typedAmount.format(conflictAmount(amount, fresh)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overBalance]);

  const failure = record.isError && !changed ? failureOf(record.error) : null;

  const tiles = photos.photos.map((photo, position) => (
    <ReceiptTile
      key={photo.id}
      id={photo.id}
      source={{ uri: photo.uri }}
      imageLabel={`Foto ${position + 1}`}
      state={photo.state}
      onRemove={locked ? undefined : { label: `Quitar foto ${position + 1}`, press: () => photos.remove(photo.id) }}
    />
  ));

  if (saved && !photos.uploading && photos.failed > 0) {
    return (
      <FormSheet title="Pago registrado" locked={false} onClose={() => {
        announce(saved.text);
        onClose();
      }}>
        <View style={[styles.banner, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
          <Text accessibilityRole="alert" style={{ color: colors.down }}>
            <Text style={styles.bold}>{failedUploadText(photos.failed)}</Text> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
          </Text>
        </View>
        <ReceiptField count={photos.count} tiles={tiles} disabled canAdd={false} onAdd={() => undefined} />
        <Button title="Reintentar la foto" onPress={() => void uploadPhotos(saved)} />
        <Button
          title="Ahora no"
          variant="outline"
          onPress={() => {
            announce(saved.text);
            onClose();
          }}
        />
      </FormSheet>
    );
  }

  return (
    <FormSheet title={`Pago a ${supplier.name}`} locked={locked} onClose={onClose}>
      {changed && (
        <View style={[styles.banner, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
          <Text accessibilityRole="alert" style={{ color: colors.down }}>
            <Text style={styles.bold}>El reparto cambió.</Text> Alguien registró otro pago mientras tanto. Revisa cómo queda y confirma; no se guardó nada.
          </Text>
        </View>
      )}
      <TextField
        label="Monto"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={shown('amount')}
        hint={`Saldo con ${supplier.name}: ${purchaseMoney(balance)}`}
      />
      <TextField
        label="Fecha"
        required
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        editable={!locked}
        value={dateText}
        onChangeText={edit(setDateText)}
        error={shown('paymentDate')}
        hint="Puede ser pasada, nunca futura."
      />
      <SelectField
        label="Medio de pago"
        required
        placeholder="Escoge el medio de pago"
        value={methodId}
        onChange={edit(setMethodId)}
        disabled={locked}
        invalid={!!shown('paymentMethodId')}
        options={options}
      />
      {shown('paymentMethodId') && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>
          {shown('paymentMethodId')}
        </Text>
      )}
      <TextField
        label="Nota (opcional)"
        maxLength={500}
        editable={!locked}
        value={notes}
        onChangeText={edit(setNotes)}
        error={null}
      />
      {withReceipts && (
        <ReceiptField
          count={photos.count}
          tiles={tiles}
          disabled={locked}
          onAdd={(uri) => photos.add(uri)}
          hint="Se ve en el pago de cada compra del reparto."
        />
      )}
      <View
        accessibilityLabel="Así se reparte"
        style={[styles.allocation, { backgroundColor: colors.page, borderColor: colors.border }]}>
        <View style={styles.title}>
          <Text accessibilityRole="header" style={[styles.bold, { color: colors.text }]}>
            Así se reparte
          </Text>
          {(allocation.isFetching || waiting) && <ActivityIndicator size="small" color={colors.textMuted} />}
        </View>
        <Text style={[styles.small, { color: colors.textMuted }]}>
          Primero la cuota sin pagar más vieja; lo que no tiene plan va al final, por fecha. Queda un pago en cada una.
        </Text>
        {previewError ? (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {previewError}
            </Text>
            <Button title="Reintentar" variant="outline" loading={allocation.isFetching} onPress={() => void allocation.refetch()} />
          </>
        ) : !preview ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>Escribe el monto para ver cómo se reparte.</Text>
        ) : (
          preview.lines.map((line) => (
            <View
              key={line.purchaseId}
              accessible
              accessibilityLabel={`${allocationTitle(line)}, se paga ${purchaseMoney(line.amount)}, queda ${purchaseMoney(line.remaining)}, ${allocationNote(line)}`}
              style={[styles.line, { borderTopColor: colors.border }]}>
              <View style={styles.grow}>
                <Text style={{ color: colors.text }}>{allocationTitle(line)}</Text>
                <Text style={[styles.small, { color: colors.textMuted }]}>
                  {allocationNote(line)} · queda en {purchaseMoney(line.remaining)}
                </Text>
              </View>
              <Text style={[styles.bold, { color: colors.text }]}>{purchaseMoney(line.amount)}</Text>
            </View>
          ))
        )}
      </View>
      {cash && (
        <Aside>
          Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un Retiro en tu turno; el reporte no lo cuenta dos veces.
        </Aside>
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {record.inDoubt ? (
        <InDoubt write={record} review="las compras del proveedor" reread={rereadPayables} onRetry={retry} onDiscarded={onClose} />
      ) : (
        <Button
          title={locked ? 'Guardando...' : changed ? 'Confirmar pago' : 'Registrar pago'}
          loading={locked}
          disabled={submitted && ready && !preview}
          onPress={save}
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12 },
  allocation: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
  small: { fontSize: 13 },
});
