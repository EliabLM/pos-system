import type { Sale } from '@pos/dto-types';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';

import { Choices } from '@/features/sell/controls';
import { styles } from '@/features/sell/styles';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { money, parseAmount } from '@/features/shift/format';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { useAddAbono } from './use-abono';

/** Abonar a venta a crédito: the money enters the open shift of the person signed in. */
export function AbonoForm({ sale }: { sale: Sale }) {
  const colors = useColors();
  const router = useRouter();
  const current = useCurrentShift();
  const methods = usePaymentMethods();
  const add = useAddAbono(sale.id);
  const [amountText, setAmountText] = useState('');
  const [methodId, setMethodId] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const owes = sale.status === 'CREDIT' && sale.balance > 0;
  // Nobody knows if it was saved: the form stays, with its Idempotency-Key,
  // even if the sale or the shift read again say there is nothing to do.
  const retry = add.isError && isOutcomeUnknown(add.error);
  const done = add.isSuccess && (
    <Text accessibilityRole="alert" style={{ color: colors.primary }}>
      Abono registrado
    </Text>
  );
  if (!owes && !retry) return done ? <Card>{done}</Card> : null;

  const heading = (title: string) => (
    <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
      {title}
    </Text>
  );

  if (!retry) {
    // With a shift already known, a failed refresh keeps the form.
    if (current.data === undefined) {
      return (
        <Card>
          {heading('Abonar')}
          {current.isPending ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(current.error)}
              </Text>
              <Button title="Reintentar" loading={current.isFetching} onPress={() => void current.refetch()} />
            </>
          )}
        </Card>
      );
    }
    if (current.data === null) {
      return (
        <Card>
          {done}
          {heading('Abre un turno para abonar')}
          <Text style={{ color: colors.textMuted }}>El abono entra en tu turno abierto.</Text>
          <Button title="Ir a Turno" onPress={() => router.navigate('/shift')} />
        </Card>
      );
    }
    if (current.data.status === 'CLOSING') {
      return (
        <Card>
          {done}
          {heading('Este turno está en cierre')}
          <Text style={{ color: colors.textMuted }}>Ya se contó su efectivo: termina el cierre en la pestaña Turno.</Text>
        </Card>
      );
    }
  }

  const selected = methodId ?? (methods.data?.find((method) => method.type === 'CASH') ?? methods.data?.[0])?.id ?? null;

  /** Other data is another attempt: what happened to the last one no longer applies. */
  function edit(change: () => void) {
    if (add.isPending) return;
    change();
    setInvalid(null);
    add.reset();
  }

  function submit() {
    const amount = parseAmount(amountText);
    if (!amount) return setInvalid('Escribe un monto mayor que cero');
    // On a retry the balance may already count this abono: the API answers what it saved.
    if (!retry && amount > sale.balance) {
      return setInvalid(`El abono no puede superar el saldo por cobrar (${money.format(sale.balance)})`);
    }
    if (!selected) return setInvalid('Elige el medio de pago');
    setInvalid(null);
    add.mutate(
      { paymentMethodId: selected, amount, ...(reference.trim() ? { reference: reference.trim() } : {}) },
      {
        onSuccess: () => {
          setAmountText('');
          setReference('');
        },
      },
    );
  }

  const failure = invalid ?? (add.isError ? failureOf(add.error) : null);
  const input = [styles.input, { borderColor: colors.border, color: colors.text }];

  return (
    <Card>
      {heading('Abonar')}
      {done}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Monto</Text>
        <TextInput
          accessibilityLabel="Monto del abono"
          keyboardType="decimal-pad"
          placeholder={money.format(sale.balance)}
          placeholderTextColor={colors.textMuted}
          editable={!add.isPending}
          value={amountText}
          onChangeText={(text) => edit(() => setAmountText(text))}
          style={input}
        />
      </View>
      <Choices
        label="Medio de pago"
        query={methods}
        empty="No hay medios de pago activos"
        selected={selected}
        name={(method) => method.name}
        onSelect={(id) => edit(() => setMethodId(id))}
      />
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Referencia (opcional)</Text>
        <TextInput
          accessibilityLabel="Referencia (opcional)"
          maxLength={255}
          editable={!add.isPending}
          value={reference}
          onChangeText={(text) => edit(() => setReference(text))}
          style={input}
        />
      </View>
      {failure && (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      <Button title={retry && !invalid ? 'Reintentar' : 'Registrar abono'} loading={add.isPending} onPress={submit} />
    </Card>
  );
}
