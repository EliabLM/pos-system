import type { ShiftMovementRequest } from '@pos/dto-types';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { failureOf } from './failure';
import { parseAmount } from './format';
import { useRecordMovement } from './use-shift';

type MovementType = ShiftMovementRequest['type'];

const TYPES: Record<MovementType, { label: string; hint: string; action: string; done: string }> = {
  WITHDRAWAL: { label: 'Retiro', hint: 'Sale efectivo', action: 'Registrar retiro', done: 'Retiro registrado' },
  DEPOSIT: { label: 'Ingreso', hint: 'Entra efectivo', action: 'Registrar ingreso', done: 'Ingreso registrado' },
};

/** A retiro or ingreso of the open shift. Once saved it is never edited or deleted. */
export function MovementForm({ shiftId }: { shiftId: string }) {
  const colors = useColors();
  const record = useRecordMovement();
  const [type, setType] = useState<MovementType>('WITHDRAWAL');
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  /** Other data is another attempt: what happened to the last one no longer applies. */
  function edit(change: () => void) {
    change();
    setInvalid(null);
    record.reset();
  }

  function submit() {
    const amount = parseAmount(amountText);
    if (!amount) return setInvalid('Escribe un monto mayor que cero');
    if (!reason.trim()) return setInvalid('Escribe el motivo');
    setInvalid(null);
    record.mutate(
      { shiftId, type, amount, reason: reason.trim() },
      {
        onSuccess: () => {
          setAmountText('');
          setReason('');
        },
      },
    );
  }

  const failure = invalid ?? (record.isError ? failureOf(record.error) : null);
  const retry = !invalid && record.isError && isOutcomeUnknown(record.error);
  const inputStyle = [styles.input, { borderColor: colors.border, color: colors.text }];

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Retiro o ingreso
        </Text>
        <Text style={{ color: colors.textMuted }}>
          Un movimiento no se edita ni se borra. Si te equivocas, registra el contrario y explica por qué.
        </Text>
      </View>

      <View accessibilityRole="radiogroup" accessibilityLabel="Tipo de movimiento" style={styles.types}>
        {(Object.keys(TYPES) as MovementType[]).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={TYPES[key].label}
            accessibilityState={{ checked: type === key, disabled: record.isPending }}
            disabled={record.isPending}
            onPress={() => edit(() => setType(key))}
            style={[styles.type, { borderColor: type === key ? colors.primary : colors.border }]}>
            <Text style={[styles.typeLabel, { color: colors.text }]}>{TYPES[key].label}</Text>
            <Text style={{ color: colors.textMuted }}>{TYPES[key].hint}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Monto</Text>
        <TextInput
          accessibilityLabel="Monto"
          keyboardType="decimal-pad"
          placeholder="$ 0"
          placeholderTextColor={colors.textMuted}
          editable={!record.isPending}
          value={amountText}
          onChangeText={(text) => edit(() => setAmountText(text))}
          style={inputStyle}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Motivo</Text>
        <TextInput
          accessibilityLabel="Motivo"
          placeholder="Por qué entra o sale este efectivo"
          placeholderTextColor={colors.textMuted}
          maxLength={500}
          editable={!record.isPending}
          value={reason}
          onChangeText={(text) => edit(() => setReason(text))}
          style={inputStyle}
        />
      </View>

      {failure && (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      {record.isSuccess && (
        <Text accessibilityRole="alert" style={{ color: colors.primary }}>
          {TYPES[record.variables.type].done}
        </Text>
      )}
      <Button title={retry ? 'Reintentar' : TYPES[type].action} loading={record.isPending} onPress={submit} />
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  types: { flexDirection: 'row', gap: 8 },
  type: { flex: 1, borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 2 },
  typeLabel: { fontSize: 15, fontWeight: '500' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  error: { fontSize: 14 },
});
