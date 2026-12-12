import type { Shift, ShiftCloseResult, ShiftOption } from '@pos/dto-types';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning, warnBeforeLeaving } from '@/features/session/leave-warning';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { CountCash, FinishClose } from './close-shift';
import { ClosedNotice } from './closed-notice';
import { failureOf } from './failure';
import { dateTime, money, parseAmount } from './format';
import { MovementForm } from './movement-form';
import { Row } from './row';
import { ShiftHistory } from './shift-history';
import { UnclosedShifts } from './unclosed-shifts';
import {
  refetchUnclosedShifts,
  rereadShift,
  useCurrentShift,
  useOpenShift,
  useShiftOptions,
  useShiftSummary,
} from './use-shift';

export function ShiftScreen() {
  const colors = useColors();
  const current = useCurrentShift();
  const options = useShiftOptions();
  const summary = useShiftSummary();
  const refetch = () => {
    void Promise.all([current.refetch(), options.refetch(), summary.refetch()]);
    refetchUnclosedShifts();
  };
  const refreshing = (current.isFetching || options.isFetching) && !current.isPending;
  const [countingId, setCountingId] = useState<string | null>(null);
  const [justClosed, setJustClosed] = useState<ShiftCloseResult | null>(null);

  let content;
  if (current.isPending) {
    content = <ActivityIndicator color={colors.primary} />;
  } else if (current.data === undefined) {
    content = <Failure message={failureOf(current.error)} loading={current.isFetching} onRetry={refetch} />;
  } else if (current.data?.status === 'CLOSING') {
    content = <FinishClose key={current.data.id} shift={current.data} onClosed={setJustClosed} />;
  } else if (current.data && current.data.id === countingId) {
    content = <CountCash shift={current.data} onCancel={() => setCountingId(null)} />;
  } else if (current.data) {
    const { id } = current.data;
    content = (
      <OpenShift
        shift={current.data}
        summary={summary}
        onClose={() => {
          setJustClosed(null);
          setCountingId(id);
        }}
      />
    );
  } else {
    content = (
      <>
        {justClosed && <ClosedNotice title="Turno cerrado" result={justClosed} />}
        <Opening options={options} onRetry={refetch} />
      </>
    );
  }

  return (
    <ShiftHistory enabled={current.data !== undefined} refreshing={refreshing} onRefresh={refetch}>
      {current.isError && current.data !== undefined && (
        <Text style={{ color: colors.warningText }}>
          No se pudo actualizar el turno. Desliza hacia abajo para intentarlo de nuevo
        </Text>
      )}
      {content}
      {current.data !== undefined && <UnclosedShifts />}
    </ShiftHistory>
  );
}

function Failure({
  message,
  action = 'Reintentar',
  loading,
  onRetry,
}: {
  message: string;
  action?: string;
  loading: boolean;
  onRetry: () => void;
}) {
  const colors = useColors();
  return (
    <Card>
      <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
        {message}
      </Text>
      <Button title={action} loading={loading} onPress={onRetry} />
    </Card>
  );
}

function OpenShift({
  shift,
  summary,
  onClose,
}: {
  shift: Shift;
  summary: ReturnType<typeof useShiftSummary>;
  onClose: () => void;
}) {
  const colors = useColors();
  return (
    <>
      <Card>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Turno abierto
        </Text>
        <Text style={[styles.subtitle, { color: colors.text }]}>
          {shift.cashRegister.name} · {shift.store.name}
        </Text>
        <Row label="Desde" value={dateTime.format(new Date(shift.openedAt))} />
        <Row label="Base" value={money.format(shift.base)} />
        {summary.data ? (
          <>
            <Row label="Ingresos" value={money.format(summary.data.deposits)} />
            <Row label="Retiros" value={money.format(summary.data.withdrawals)} />
            <Row label="Ventas" value={String(summary.data.salesCount)} />
          </>
        ) : summary.isError ? (
          <>
            <Text style={[styles.error, { color: colors.destructive }]}>{failureOf(summary.error)}</Text>
            <Button title="Cargar el resumen" variant="outline" onPress={() => void summary.refetch()} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Card>
      <MovementForm shiftId={shift.id} />
      <Button title="Cerrar turno" variant="outline" onPress={() => warnBeforeLeaving(onClose)} />
    </>
  );
}

function Opening({ options, onRetry }: { options: ReturnType<typeof useShiftOptions>; onRetry: () => void }) {
  const colors = useColors();
  const open = useOpenShift();
  useLeaveWarning(open.locked);
  const [cashRegisterId, setCashRegisterId] = useState<string | null>(null);
  const [baseText, setBaseText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  if (options.isPending) return <ActivityIndicator color={colors.primary} />;
  const notice = options.isError && (
    <Failure
      message={failureOf(options.error)}
      action={open.inDoubt ? 'Reintentar cajas' : 'Reintentar'}
      loading={options.isFetching}
      onRetry={onRetry}
    />
  );
  if (!options.data) return notice;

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

  const failure = invalid ?? (open.isError ? failureOf(open.error) : null);

  return (
    <>
      {notice}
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
                locked={open.locked}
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
            editable={!open.locked}
            value={baseText}
            onChangeText={(text) => {
              if (open.locked) return;
              setBaseText(text);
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
        {open.inDoubt ? (
          <InDoubt
            write={open}
            review="si el turno quedó abierto"
            reread={rereadShift}
            onDiscarded={() => {
              setCashRegisterId(null);
              setBaseText('');
            }}
          />
        ) : (
          <Button title="Abrir turno" loading={open.isPending} onPress={submit} />
        )}
      </Card>
    </>
  );
}

function RegisterOption({
  option,
  checked,
  locked,
  onPress,
}: {
  option: ShiftOption;
  checked: boolean;
  locked: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const holder = option.openShift?.openedBy.name;
  const status = holder ? `Abierta por ${holder}` : 'Libre';
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${option.name}, ${option.store.name}, ${holder ? `abierta por ${holder}` : 'libre'}`}
      accessibilityState={{ checked, disabled: locked || Boolean(holder) }}
      disabled={locked || Boolean(holder)}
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
});
