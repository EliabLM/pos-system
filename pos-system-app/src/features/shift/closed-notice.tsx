import type { ShiftCloseResult } from '@pos/dto-types';
import { StyleSheet, Text, View } from 'react-native';

import { cancelledOnCloseNotice } from '@/features/pending-sales/format';
import { useColors } from '@/ui/theme';

/** A shift was just closed, and how many ventas pendientes de aprobación that cancelled. */
export function ClosedNotice({ title, result }: { title: string; result: ShiftCloseResult }) {
  const colors = useColors();
  const cancelled = cancelledOnCloseNotice(result.cancelledPendingSales);
  return (
    <View style={styles.notice}>
      <Text accessibilityRole="alert" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {cancelled && (
        <Text accessibilityRole="alert" style={{ color: colors.warningText }}>
          {cancelled}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { gap: 4 },
  title: { fontSize: 15, fontWeight: '500' },
});
