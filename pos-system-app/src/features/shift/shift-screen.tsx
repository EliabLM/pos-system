import { ApiClientError } from '@pos/api-client';
import type { Shift, ShiftOption } from '@pos/dto-types';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { Card, Screen } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { dateTime, money, parseAmount } from './format';
import { useCurrentShift, useOpenShift, useShiftOptions } from './use-shift';

/** An answer of the API says why; anything else is the connection. */
const failureOf = (error: Error) => (error instanceof ApiClientError ? error.message : OFFLINE_MESSAGE);

export function ShiftScreen() {
  const colors = useColors();
  const current = useCurrentShift();
  const options = useShiftOptions();
  const refetch = () => void Promise.all([current.refetch(), options.refetch()]);
  const refreshing = (current.isFetching || options.isFetching) && !current.isPending;

  let content;
  if (current.isPending) {
    content = <ActivityIndicator color={colors.primary} />;
  } else if (current.isError) {
    content = <Failure message={failureOf(current.error)} loading={current.isFetching} onRetry={refetch} />;
  } else if (current.data) {
    content = <OpenShift shift={current.data} />;
  } else {
    content = <Opening options={options} onRetry={refetch} />;
  }

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}>{content}</Screen>
  );
}

function Failure({ message, loading, onRetry }: { message: string; loading: boolean; onRetry: () => void }) {
  const colors = useColors();
  return (
    <Card>
      <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
        {message}
      </Text>
      <Button title="Reintentar" loading={loading} onPress={onRetry} />
    </Card>
  );
}

function OpenShift({ shift }: { shift: Shift }) {
  const colors = useColors();
  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Turno abierto
      </Text>
      <Text style={[styles.subtitle, { color: colors.text }]}>
        {shift.cashRegister.name} · {shift.store.name}
      </Text>
      <Row label="Desde" value={dateTime.format(new Date(shift.openedAt))} />
      <Row label="Base" value={money.format(shift.base)} />
    </Card>
  );
}

function Opening({ options, onRetry }: { options: ReturnType<typeof useShiftOptions>; onRetry: () => void }) {
  const colors = useColors();
  const open = useOpenShift();
  const [cashRegisterId, setCashRegisterId] = useState<string | null>(null);
  const [baseText, setBaseText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  if (options.isPending) return <ActivityIndicator color={colors.primary} />;
  if (options.isError) {
    return <Failure message={failureOf(options.error)} loading={options.isFetching} onRetry={onRetry} />;
  }

  const selected = options.data.find((option) => option.id === cashRegisterId && !option.openShift) ?? null;
  const base = parseAmount(baseText);
  const difference =
    selected?.lastCountedCash != null && base !== null ? base - selected.lastCountedCash : null;

  function submit() {
    if (!selected) return setInvalid('Elige una caja libre');
    if (base === null) return setInvalid('Escribe la base que contaste en la caja');
    setInvalid(null);
    open.mutate({ cashRegisterId: selected.id, base });
  }

  const offline = open.isError && !(open.error instanceof ApiClientError);
  const failure = invalid ?? (open.isError ? failureOf(open.error) : null);

  return (
    <Card>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          No tienes un turno abierto
        </Text>
        <Text style={{ color: colors.textMuted }}>Elige una caja libre y cuenta la base.</Text>
      </View>

      {options.data.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>No hay cajas activas donde abrir un turno</Text>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel="Caja" style={styles.options}>
          {options.data.map((option) => (
            <RegisterOption
              key={option.id}
              option={option}
              checked={option.id === selected?.id}
              onPress={() => {
                setCashRegisterId(option.id);
                setInvalid(null);
                open.reset();
              }}
            />
          ))}
        </View>
      )}

      {selected?.lastCountedCash != null && (
        <Text style={{ color: colors.textMuted }}>
          Último cierre de esta caja: {money.format(selected.lastCountedCash)} (solo referencia)
        </Text>
      )}

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Base contada</Text>
        <TextInput
          accessibilityLabel="Base contada"
          keyboardType="decimal-pad"
          placeholder="$ 0"
          placeholderTextColor={colors.textMuted}
          value={baseText}
          onChangeText={(text) => {
            setBaseText(text);
            // Another base is another attempt: the failure of the last one no longer applies.
            open.reset();
          }}
          style={[styles.input, { borderColor: colors.border, color: colors.text }]}
        />
      </View>

      {difference !== null && difference !== 0 && (
        <Text style={{ color: colors.warningText }}>Diferencia de apertura: {money.format(difference)}</Text>
      )}

      {failure && (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
          {failure}
        </Text>
      )}
      {offline && !invalid ? (
        <Button title="Reintentar" loading={open.isPending} onPress={submit} />
      ) : (
        <Button title="Abrir turno" loading={open.isPending} onPress={submit} />
      )}
    </Card>
  );
}

function RegisterOption({ option, checked, onPress }: { option: ShiftOption; checked: boolean; onPress: () => void }) {
  const colors = useColors();
  const holder = option.openShift?.openedBy.name;
  const status = holder ? `Abierta por ${holder}` : 'Libre';
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${option.name}, ${option.store.name}, ${holder ? `abierta por ${holder}` : 'libre'}`}
      accessibilityState={{ checked, disabled: Boolean(holder) }}
      disabled={Boolean(holder)}
      onPress={onPress}
      style={[
        styles.option,
        { borderColor: checked ? colors.primary : colors.border },
        holder ? styles.disabled : null,
      ]}>
      <View style={styles.optionText}>
        <Text style={[styles.optionName, { color: colors.text }]}>{option.name}</Text>
        <Text style={{ color: colors.textMuted }}>{option.store.name}</Text>
      </View>
      <Text style={{ color: holder ? colors.textMuted : colors.primary }}>{status}</Text>
    </Pressable>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  subtitle: { fontSize: 15, fontWeight: '500' },
  error: { fontSize: 14 },
  options: { gap: 8 },
  option: {
    borderWidth: 1,
    borderRadius: radius.control,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  optionText: { flexShrink: 1, gap: 2 },
  optionName: { fontSize: 15, fontWeight: '500' },
  disabled: { opacity: 0.6 },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  value: { fontSize: 15, fontWeight: '500' },
});
