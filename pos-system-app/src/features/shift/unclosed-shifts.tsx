import type { Shift, ShiftCloseResult } from '@pos/dto-types';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useMe } from '@/features/session/app-session';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { CountCash, FinishClose } from './close-shift';
import { ClosedNotice } from './closed-notice';
import { failureOf } from './failure';
import { dateTime } from './format';
import { useUnclosedShifts } from './use-shift';

/**
 * Only for the owner: the shifts other people have open or in closing, each
 * with its cierre forzado. The own one is above, with its normal close.
 */
export function UnclosedShifts() {
  const colors = useColors();
  const { data: me } = useMe();
  const owner = me?.role === 'OWNER';
  const list = useUnclosedShifts(owner);
  /** The shift being forced closed. */
  const [forcingId, setForcingId] = useState<string | null>(null);
  const [justClosed, setJustClosed] = useState<ShiftCloseResult | null>(null);

  if (!me || !owner) return null;
  const others = list.data?.filter((shift) => shift.openedBy.id !== me.user.id);
  const stop = () => setForcingId(null);
  const closed = (result: ShiftCloseResult) => {
    stop();
    setJustClosed(result);
  };

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Turnos sin cerrar
        </Text>
        <Text style={{ color: colors.textMuted }}>Abiertos o en cierre, de todas tus cajas</Text>
      </View>
      {justClosed && <ClosedNotice title="Turno cerrado a la fuerza" result={justClosed} />}
      {others ? (
        others.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>No hay turnos de otras personas sin cerrar</Text>
        ) : (
          others.map((shift) => {
            if (shift.id !== forcingId) {
              return (
                <Summary
                  key={shift.id}
                  shift={shift}
                  onForce={() => {
                    setJustClosed(null);
                    setForcingId(shift.id);
                  }}
                />
              );
            }
            return shift.status === 'CLOSING' ? (
              <FinishClose key={shift.id} shift={shift} forced onClosed={closed} onCancel={stop} />
            ) : (
              <CountCash key={shift.id} shift={shift} forced onCancel={stop} />
            );
          })
        )
      ) : list.isError ? (
        // Its own button: the current shift above has its «Reintentar».
        <>
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
            No se pudieron cargar los turnos sin cerrar. {failureOf(list.error)}
          </Text>
          <Button
            title="Reintentar turnos sin cerrar"
            variant="outline"
            loading={list.isFetching}
            onPress={() => void list.refetch()}
          />
        </>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
    </View>
  );
}

function Summary({ shift, onForce }: { shift: Shift; onForce: () => void }) {
  const colors = useColors();
  return (
    <Card>
      <View style={styles.heading}>
        <Text style={[styles.name, { color: colors.text }]}>
          {shift.cashRegister.name} · {shift.store.name}
        </Text>
        <Text style={{ color: colors.textMuted }}>
          {shift.openedBy.name} · desde {dateTime.format(new Date(shift.openedAt))} ·{' '}
          {shift.status === 'CLOSING' ? 'En cierre' : 'Abierto'}
        </Text>
      </View>
      <Button
        title="Forzar cierre"
        accessibilityLabel={`Forzar cierre, ${shift.cashRegister.name}`}
        variant="outline"
        onPress={onForce}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600' },
  name: { fontSize: 15, fontWeight: '500' },
  error: { fontSize: 14 },
});
