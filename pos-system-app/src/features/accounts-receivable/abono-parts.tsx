import type { Shift } from '@pos/dto-types';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { FormSheet } from '@/features/purchases/form-sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { abonoShiftText } from './split-abono';

export function Banner({ tone, children }: { tone: 'danger' | 'warning'; children: React.ReactNode }) {
  const colors = useColors();
  const look =
    tone === 'danger'
      ? { backgroundColor: colors.destructiveWash, borderColor: colors.destructive, color: colors.down }
      : { backgroundColor: colors.warning, borderColor: colors.amber, color: colors.warningText };
  return (
    <View style={[styles.banner, { backgroundColor: look.backgroundColor, borderColor: look.borderColor }]}>
      <Text accessibilityRole="alert" style={{ color: look.color }}>
        {children}
      </Text>
    </View>
  );
}

export const Bold = ({ children }: { children: string }) => <Text style={styles.bold}>{children}</Text>;

export function ShiftNote({ shift }: { shift: Shift }) {
  const colors = useColors();
  return (
    <View style={[styles.note, { backgroundColor: colors.track }]}>
      <SymbolView name={{ ios: 'clock', android: 'schedule', web: 'schedule' }} tintColor={colors.text} size={16} />
      <Text style={[styles.noteText, { color: colors.text }]}>{abonoShiftText(shift)}</Text>
    </View>
  );
}

export function NoShiftSheet({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <FormSheet title={title} onClose={onClose}>
      <Banner tone="warning">
        <Bold>No tienes un turno abierto.</Bold> Los abonos entran en tu turno, como un cobro. Si tu turno está en cierre, termínalo y abre
        otro.
      </Banner>
      <Button
        title="Abrir turno"
        onPress={() => {
          onClose();
          router.navigate('/shift');
        }}
      />
      <Button title="Ahora no" variant="outline" onPress={onClose} />
    </FormSheet>
  );
}

export function CheckingShiftSheet({ title, error, loading, onRetry, onClose }: { title: string; error: Error | null; loading: boolean; onRetry: () => void; onClose: () => void }) {
  const colors = useColors();
  return (
    <FormSheet title={title} onClose={onClose}>
      {error ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(error)}
          </Text>
          <Button title="Reintentar" loading={loading} onPress={onRetry} />
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Buscando tu turno abierto" color={colors.primary} />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12 },
  bold: { fontWeight: '700' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.control, padding: 12 },
  noteText: { flex: 1, fontSize: 14 },
});
