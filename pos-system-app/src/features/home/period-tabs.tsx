import { Pressable, StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { PERIODS, type Period } from './periods';

export function PeriodTabs({ label, value, onChange }: { label: string; value: Period; onChange: (period: Period) => void }) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.track, { backgroundColor: colors.track }]}>
      {PERIODS.map((period) => {
        const selected = period.value === value;
        return (
          <Pressable
            key={period.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={period.label}
            onPress={() => onChange(period.value)}
            style={[styles.tab, selected && { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.text, { color: selected ? colors.text : colors.textMuted }, selected && styles.selected]}>
              {period.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: radius.control, padding: 3 },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control - 2, borderWidth: 1, borderColor: 'transparent' },
  text: { fontSize: 14 },
  selected: { fontWeight: '600' },
});
