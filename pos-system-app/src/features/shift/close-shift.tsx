import type { Shift, ShiftCloseResult } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { failureOf } from './failure';
import { money, parseAmount } from './format';
import { Row } from './row';
import { useCloseShift, useCountShift, useForceCloseShift } from './use-shift';

/** Which shift a cierre forzado is about. */
const subjectOf = (shift: Shift) =>
  `${shift.cashRegister.name} · ${shift.store.name} · turno de ${shift.openedBy.name}`;

/**
 * First step of the blind close: count the cash without seeing what should be
 * there. Once registered the count is fixed. `forced`: the owner counts the
 * shift of another person.
 */
export function CountCash({ shift, forced, onCancel }: { shift: Shift; forced?: boolean; onCancel: () => void }) {
  const colors = useColors();
  const count = useCountShift();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  function submit() {
    const countedCash = parseAmount(text);
    if (countedCash === null) return setInvalid('Escribe el efectivo que contaste en la caja');
    setInvalid(null);
    count.mutate({ shiftId: shift.id, countedCash });
  }

  const retry = !invalid && count.isError && isOutcomeUnknown(count.error);
  const failure = invalid ?? (count.isError ? failureOf(count.error) : null);

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {forced ? 'Cierre forzado' : 'Cerrar turno'}
        </Text>
        {forced && <Text style={[styles.subtitle, { color: colors.text }]}>{subjectOf(shift)}</Text>}
        <Text style={{ color: colors.textMuted }}>
          Cuenta el efectivo de la caja. El conteo queda fijo: después no se puede cambiar y el turno ya no admite
          ventas ni movimientos.
        </Text>
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Efectivo contado</Text>
        <TextInput
          accessibilityLabel="Efectivo contado"
          keyboardType="decimal-pad"
          placeholder="$ 0"
          placeholderTextColor={colors.textMuted}
          value={text}
          onChangeText={(value) => {
            setText(value);
            // Another amount is another attempt.
            setInvalid(null);
            count.reset();
          }}
          style={[styles.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>
      {failure && <Failure message={failure} />}
      <Button title={retry ? 'Reintentar' : 'Registrar conteo'} loading={count.isPending} onPress={submit} />
      <Button title="Cancelar" variant="outline" onPress={onCancel} />
    </Card>
  );
}

interface FinishCloseProps {
  shift: Shift;
  onClosed: (result: ShiftCloseResult) => void;
  /** The owner closes the shift of another person, and may leave it for later. */
  forced?: boolean;
  onCancel?: () => void;
}

/** Second step, also where a closing shift is resumed: the arqueo and the note. */
export function FinishClose({ shift, onClosed, forced, onCancel }: FinishCloseProps) {
  const colors = useColors();
  const ownClose = useCloseShift(onClosed);
  const forcedClose = useForceCloseShift(onClosed);
  const close = forced ? forcedClose : ownClose;
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const { count } = shift;
  const difference = count?.difference ?? 0;

  function submit() {
    if (difference !== 0 && !note.trim()) return setInvalid('Escribe una nota que explique el descuadre');
    setInvalid(null);
    close.mutate({ shiftId: shift.id, note: note.trim() || null });
  }

  const retry = !invalid && close.isError && isOutcomeUnknown(close.error);
  const failure = invalid ?? (close.isError ? failureOf(close.error) : null);

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {forced ? 'Cierre forzado' : 'Turno en cierre'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.text }]}>
          {forced ? subjectOf(shift) : `${shift.cashRegister.name} · ${shift.store.name}`}
        </Text>
        <Text style={{ color: colors.textMuted }}>
          {forced
            ? 'El conteo ya quedó registrado y no se vuelve a contar. El turno quedará marcado como forzado.'
            : 'El conteo ya quedó registrado. Solo falta cerrar el turno.'}
        </Text>
      </View>
      {count && (
        <>
          <Row label="Efectivo esperado" value={money.format(count.expectedCash)} />
          <Row label="Efectivo contado" value={money.format(count.countedCash)} />
          <Text style={[styles.subtitle, { color: difference === 0 ? colors.text : colors.warningText }]}>
            {difference === 0
              ? 'Cuadra'
              : `${difference > 0 ? 'Sobrante' : 'Faltante'}: ${money.format(Math.abs(difference))}`}
          </Text>
        </>
      )}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>
          {difference === 0 ? 'Nota (opcional)' : 'Nota (obligatoria)'}
        </Text>
        <TextInput
          accessibilityLabel="Nota del cierre"
          multiline
          maxLength={2000}
          placeholder={difference === 0 ? '' : 'Explica el descuadre'}
          placeholderTextColor={colors.textMuted}
          value={note}
          onChangeText={(value) => {
            setNote(value);
            setInvalid(null);
            close.reset();
          }}
          style={[styles.input, styles.note, { borderColor: colors.border, color: colors.text }]}
        />
      </View>
      {failure && <Failure message={failure} />}
      <Button
        title={retry ? 'Reintentar' : forced ? 'Cerrar turno a la fuerza' : 'Cerrar turno'}
        loading={close.isPending}
        onPress={submit}
      />
      {onCancel && <Button title="Cerrar más tarde" variant="outline" onPress={onCancel} />}
    </Card>
  );
}

function Failure({ message }: { message: string }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
      {message}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  subtitle: { fontSize: 15, fontWeight: '500' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  note: { minHeight: 88, paddingVertical: 10, textAlignVertical: 'top' },
  error: { fontSize: 14 },
});
