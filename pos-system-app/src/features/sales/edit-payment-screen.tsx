import type { Sale, UpdateSalePaymentRequest } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { announce } from '@/features/expenses/notice';
import { typedAmount } from '@/features/expenses/format';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { money, parseAmount } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { rereadAfterAbono } from './use-abono';
import { useUpdatePayment } from './use-payment-changes';
import { useSale } from './use-sales';

type Payment = Sale['payments'][number];

export function EditPaymentScreen() {
  const colors = useColors();
  const { saleId, paymentId } = useLocalSearchParams<{ saleId: string; paymentId: string }>();
  const sale = useSale(saleId);
  const found = sale.data?.payments.find((item) => item.id === paymentId);
  const [first, setFirst] = useState(found);
  if (!first && found) setFirst(found);

  if (sale.data && first) return <Form sale={sale.data} payment={first} />;
  return (
    <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
      {sale.isPending ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {sale.error ? failureOf(sale.error) : 'Este abono ya no existe'}
          </Text>
          <Button title="Reintentar" loading={sale.isFetching} onPress={() => void sale.refetch()} />
        </>
      )}
    </View>
  );
}

function Form({ sale, payment }: { sale: Sale; payment: Payment }) {
  const colors = useColors();
  const update = useUpdatePayment(sale.id, payment.id);
  useLeaveWarning(update.locked);
  const [amountText, setAmountText] = useState(typedAmount.format(payment.amount));
  const [reference, setReference] = useState(payment.reference ?? '');
  const [notes, setNotes] = useState(payment.notes ?? '');

  const available = sale.balance + payment.amount;
  const amount = parseAmount(amountText);
  const amountError = update.locked
    ? null
    : !amount
      ? 'Ingresa un monto mayor a 0'
      : amount > available
        ? 'El monto excede el saldo pendiente'
        : null;

  function edit(change: () => void) {
    if (update.locked) return;
    change();
    update.reset();
  }

  function done() {
    announce('Abono actualizado');
    router.back();
  }

  function submit() {
    if (!amount || amount > available) return;
    const changes: UpdateSalePaymentRequest = {
      ...(amount === payment.amount ? {} : { amount }),
      ...(reference.trim() === (payment.reference ?? '') ? {} : { reference: reference.trim() || null }),
      ...(notes.trim() === (payment.notes ?? '') ? {} : { notes: notes.trim() || null }),
    };
    if (Object.keys(changes).length === 0) return router.back();
    update.mutate(changes, { onSuccess: done });
  }

  const label = [styles.label, { color: colors.text }];
  const input = [styles.input, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }];

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text
            accessibilityLabel={`Saldo disponible para abonar: ${money.format(available)}`}
            style={{ color: colors.textMuted }}>
            Saldo disponible para abonar:{' '}
            <Text style={[styles.strong, { color: colors.text }]}>{money.format(available)}</Text>
          </Text>

          <View style={styles.field}>
            <Text style={label}>
              Monto <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <TextInput
              accessibilityLabel="Monto"
              keyboardType="decimal-pad"
              editable={!update.locked}
              value={amountText}
              onChangeText={(text) => edit(() => setAmountText(text))}
              style={[input, amountError !== null && { borderColor: colors.destructive }]}
            />
            {amountError && (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
                {amountError}
              </Text>
            )}
          </View>

          <View style={styles.field}>
            <Text style={label}>Medio de pago</Text>
            <View
              accessible
              accessibilityLabel={`Medio de pago: ${payment.paymentMethod.name}`}
              style={[styles.input, styles.fixed, { borderColor: colors.border }]}>
              <Text style={[styles.value, { color: colors.text }]}>{payment.paymentMethod.name}</Text>
              <SymbolView
                name={{ ios: 'info.circle', android: 'info', web: 'info' }}
                tintColor={colors.textMuted}
                size={16}
              />
            </View>
            <Text style={[styles.error, { color: colors.textMuted }]}>
              El medio de pago no se cambia. Si quedó mal, elimina el abono y regístralo de nuevo.
            </Text>
          </View>

          <View style={styles.field}>
            <Text style={label}>Referencia (opcional)</Text>
            <TextInput
              accessibilityLabel="Referencia (opcional)"
              maxLength={255}
              editable={!update.locked}
              value={reference}
              onChangeText={(text) => edit(() => setReference(text))}
              style={input}
            />
          </View>

          <View style={styles.field}>
            <Text style={label}>Notas (opcional)</Text>
            <TextInput
              accessibilityLabel="Notas (opcional)"
              placeholder="Notas"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={2000}
              editable={!update.locked}
              value={notes}
              onChangeText={(text) => edit(() => setNotes(text))}
              style={[input, styles.notes]}
            />
          </View>

          <Text style={[styles.error, { color: colors.textMuted }]}>El cambio queda en la Bitácora con tu nombre.</Text>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          {update.isError && (
            <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
              {failureOf(update.error)}
            </Text>
          )}
          {update.inDoubt ? (
            <InDoubt
              write={update}
              review="los pagos de la venta"
              reread={() => rereadAfterAbono(sale.id)}
              onRetry={() => update.retry({ onSuccess: done })}
              onDiscarded={() => router.back()}
            />
          ) : (
            <Button title="Guardar cambios" loading={update.isPending} onPress={submit} />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  message: { padding: 24, gap: 16, justifyContent: 'center' },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 432, alignSelf: 'center' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 48, paddingHorizontal: 12, fontSize: 16 },
  fixed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  value: { fontSize: 16 },
  strong: { fontWeight: '600' },
  notes: { minHeight: 76, paddingVertical: 12, textAlignVertical: 'top' },
  error: { fontSize: 13 },
  footer: { borderTopWidth: 1, padding: 16, gap: 12 },
});
