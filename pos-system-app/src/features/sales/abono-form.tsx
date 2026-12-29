import type { Sale } from '@pos/dto-types';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';

import { Choices } from '@/features/sell/controls';
import { styles } from '@/features/sell/styles';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { money, parseAmount } from '@/features/shift/format';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { rereadAfterAbono, useAddAbono } from './use-abono';

export function AbonoForm({ sale, onDoubt }: { sale: Sale; onDoubt?: (doubt: boolean) => void }) {
  const colors = useColors();
  const router = useRouter();
  const current = useCurrentShift();
  const methods = usePaymentMethods();
  const add = useAddAbono(sale.id);
  useLeaveWarning(add.locked);
  const inDoubt = add.inDoubt;
  useEffect(() => {
    onDoubt?.(inDoubt);
    return () => onDoubt?.(false);
  }, [inDoubt, onDoubt]);
  const [amountText, setAmountText] = useState('');
  const [methodId, setMethodId] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const owes = sale.status === 'CREDIT' && sale.balance > 0;
  const done = add.isSuccess && (
    <Text accessibilityRole="alert" style={{ color: colors.primary }}>
      Abono registrado
    </Text>
  );
  if (!owes && !add.inDoubt) return done ? <Card>{done}</Card> : null;

  const heading = (title: string) => (
    <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
      {title}
    </Text>
  );

  if (!add.inDoubt) {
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

  function edit(change: () => void) {
    if (add.locked) return;
    change();
    setInvalid(null);
    add.reset();
  }

  function clear() {
    setAmountText('');
    setReference('');
  }

  function submit() {
    const amount = parseAmount(amountText);
    if (!amount) return setInvalid('Escribe un monto mayor que cero');
    if (amount > sale.balance) {
      return setInvalid(`El abono no puede superar el saldo por cobrar (${money.format(sale.balance)})`);
    }
    if (!selected) return setInvalid('Elige el medio de pago');
    setInvalid(null);
    add.mutate(
      { paymentMethodId: selected, amount, ...(reference.trim() ? { reference: reference.trim() } : {}) },
      { onSuccess: clear },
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
          editable={!add.locked}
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
        disabled={add.locked}
        name={(method) => method.name}
        onSelect={(id) => edit(() => setMethodId(id))}
      />
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Referencia (opcional)</Text>
        <TextInput
          accessibilityLabel="Referencia (opcional)"
          maxLength={255}
          editable={!add.locked}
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
      {add.inDoubt ? (
        <InDoubt
          write={add}
          review="los pagos de la venta"
          reread={() => rereadAfterAbono(sale.id)}
          onRetry={() => add.retry({ onSuccess: clear })}
          onDiscarded={clear}
        />
      ) : (
        <Button title="Registrar abono" loading={add.isPending} onPress={submit} />
      )}
    </Card>
  );
}
