import type { Purchase, SupplierPayment } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { typedAmount, typedDay } from '@/features/expenses/format';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { useColors } from '@/ui/theme';
import { Aside, FormSheet, TextField } from './form-sheet';
import { ReceiptField, ReceiptTile } from './receipt-field';
import { failedUploadText } from './receipt-photos';
import { changedPayment, editLimit, payableNow, paymentErrors, purchaseMoney } from './purchase-payments';
import { rereadPurchases } from './use-change-purchases';
import { useRecordPayment, useUpdatePayment } from './use-purchase-payables';
import { useReceiptPhotos, useReceiptsEnabled } from './use-receipt-photos';

interface PaymentSheetProps {
  purchase: Purchase;
  payment?: SupplierPayment;
  onDelete?: (payment: SupplierPayment) => void;
  onClose: () => void;
}

export function PaymentSheet({ purchase, payment, onDelete, onClose }: PaymentSheetProps) {
  const colors = useColors();
  const today = dayKey(new Date());
  const advance = purchase.status === 'PENDING';
  const limit = payment ? editLimit(purchase, payment.amount) : (payableNow(purchase) ?? 0);
  const methods = usePaymentMethods();
  const record = useRecordPayment(purchase.id);
  const update = useUpdatePayment(purchase.id);
  const write = payment ? update : record;
  const photos = useReceiptPhotos();
  const withReceipts = useReceiptsEnabled() && !payment;
  const [created, setCreated] = useState<SupplierPayment | null>(null);
  const locked = payment ? update.isPending : record.locked || photos.uploading;
  useLeaveWarning(record.locked || photos.uploading);

  const [amountText, setAmountText] = useState(payment ? typedAmount.format(payment.amount) : '');
  const [dateText, setDateText] = useState(typedDay(payment?.paymentDate ?? today));
  const [methodId, setMethodId] = useState(payment?.paymentMethod.id ?? '');
  const [notes, setNotes] = useState(payment?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const amount = parseAmount(amountText) ?? NaN;
  const date = parseDay(dateText) ?? '';
  const errors = paymentErrors({ amount, paymentDate: date, paymentMethodId: methodId }, limit, today);
  if (!date && dateText.trim()) errors.paymentDate = 'Escribe la fecha como DD/MM/AAAA.';
  if (payment && date === payment.paymentDate) errors.paymentDate = null;
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);

  const active = (methods.data ?? []).map((method) => ({ value: method.id, label: method.name }));
  const keptInactive = payment && methods.data && !active.some((option) => option.value === payment.paymentMethod.id);
  const options = keptInactive
    ? [{ value: payment.paymentMethod.id, label: `${payment.paymentMethod.name} (inactivo)` }, ...active]
    : active;

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (locked) return;
      write.reset();
      set(value);
    };

  function save() {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || locked) return;
    if (!payment) {
      record.mutate(
        { amount, paymentDate: date, paymentMethodId: methodId, ...(notes.trim() ? { notes: notes.trim() } : {}) },
        {
          onSuccess: async ({ purchase: saved, payment: registered }) => {
            announce(
              advance
                ? `Anticipo registrado. Faltará al recibirla: ${purchaseMoney(payableNow(saved) ?? 0)}.`
                : `Pago registrado. Saldo: ${purchaseMoney(saved.balance)}.`,
            );
            if (!withReceipts || photos.count === 0) return onClose();
            setCreated(registered);
            if ((await photos.send([{ purchaseId: purchase.id, paymentId: registered.id }], photos.unsent)) === 0) onClose();
          },
        },
      );
      return;
    }
    const changes = changedPayment(payment, { amount, paymentDate: date, paymentMethodId: methodId, notes });
    if (Object.keys(changes).length === 0) return onClose();
    update.mutate(
      { paymentId: payment.id, changes },
      {
        onSuccess: ({ purchase: saved }) => {
          announce(
            saved.status === 'PENDING'
              ? `Anticipo corregido. Faltará al recibirla: ${purchaseMoney(payableNow(saved) ?? 0)}.`
              : `Pago corregido. Saldo: ${purchaseMoney(saved.balance)}.`,
          );
          onClose();
        },
      },
    );
  }

  const noun = advance ? 'anticipo' : 'pago';
  const title = payment ? `Editar ${noun}` : advance ? 'Registrar anticipo' : 'Registrar pago';
  const failure = write.isError ? failureOf(write.error) : null;

  const tiles = photos.photos.map((photo, position) => (
    <ReceiptTile
      key={photo.id}
      id={photo.id}
      source={{ uri: photo.uri }}
      imageLabel={`Foto ${position + 1}`}
      state={photo.state === 'ready' && !created ? 'ready' : photo.state}
      onRemove={locked || created ? undefined : { label: `Quitar foto ${position + 1}`, press: () => photos.remove(photo.id) }}
    />
  ));

  if (created && photos.failed > 0) {
    const retry = async () => {
      if ((await photos.send([{ purchaseId: purchase.id, paymentId: created.id }], photos.unsent)) === 0) onClose();
    };
    return (
      <FormSheet title="Pago registrado" locked={photos.uploading} onClose={onClose}>
        <View style={[styles.banner, { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }]}>
          <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 14 }}>
            <Text style={styles.bold}>{failedUploadText(photos.failed)}</Text> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
          </Text>
        </View>
        <ReceiptField count={photos.count} tiles={tiles} disabled canAdd={false} onAdd={() => undefined} />
        <Button title={photos.uploading ? 'Reintentando…' : 'Reintentar la foto'} loading={photos.uploading} onPress={() => void retry()} />
        <Button title="Ahora no" variant="outline" disabled={photos.uploading} onPress={onClose} />
        <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
          Si eliges «Ahora no», puedes agregarla después desde el pago.
        </Text>
      </FormSheet>
    );
  }

  return (
    <FormSheet title={title} locked={locked} onClose={onClose}>
      <TextField
        label="Monto"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={shown('amount')}
        hint={payment ? `Máximo: ${purchaseMoney(limit)}` : `${advance ? 'Falta por pagar' : 'Saldo por pagar'}: ${purchaseMoney(limit)}`}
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
        hint={payment ? undefined : 'Puede ser pasada, nunca futura.'}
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
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>
        {payment ? 'Si el medio ya no está activo, el pago lo conserva.' : 'Solo los activos. «Crédito» no aparece.'}
      </Text>
      <TextField
        label="Nota (opcional)"
        maxLength={500}
        editable={!locked}
        value={notes}
        onChangeText={edit(setNotes)}
        error={null}
        hint={payment ? 'El cambio queda en la Bitácora con tu nombre.' : undefined}
      />
      {withReceipts && (
        <ReceiptField count={photos.count} tiles={tiles} disabled={locked} onAdd={(uri) => photos.add(uri)} />
      )}
      {!payment && (
        <Aside>
          Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un Retiro en tu turno.
        </Aside>
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {!payment && record.inDoubt ? (
        <InDoubt write={record} review={`los pagos ${purchase.kind === 'OPENING_BALANCE' ? 'del saldo inicial' : 'de la compra'}`} reread={rereadPurchases} onDiscarded={onClose} />
      ) : (
        <>
          <Button
            title={locked ? 'Guardando...' : payment ? 'Guardar cambios' : `Guardar ${noun}`}
            loading={locked}
            onPress={save}
          />
          {payment && onDelete && (
            <Button title={`Borrar ${noun}`} variant="danger" disabled={locked} onPress={() => onDelete(payment)} />
          )}
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 10, padding: 12 },
  bold: { fontWeight: '700' },
});
