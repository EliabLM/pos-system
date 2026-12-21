import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/ui/theme';
import { RangeSheet } from './range-sheet';
import { PRESETS, readRange, type Period, type ReportDays } from './report-range';

interface RangeFilterProps {
  period: Period;
  days: ReportDays;
  today: string;
  onChange: (period: Period) => void;
}

export function RangeFilter({ period, days, today, onChange }: RangeFilterProps) {
  const [choosing, setChoosing] = useState(false);
  const custom = typeof period !== 'string';
  const chosen = () => {
    if (typeof period === 'string') return readRange(days);
    if ('lastDays' in period) return `${period.lastDays} días`;
    return 'lastMonths' in period ? `${period.lastMonths} meses` : readRange(days);
  };
  return (
    <>
      <View accessibilityRole="radiogroup" accessibilityLabel="Período" style={styles.chips}>
        {PRESETS.map(({ value, label }) => (
          <Chip key={value} label={label} checked={period === value} onPress={() => onChange(value)} />
        ))}
        <Chip label={custom ? `Rango · ${chosen()}` : 'Rango'} checked={custom} onPress={() => setChoosing(true)} />
      </View>
      {choosing && (
        <RangeSheet
          initial={days}
          today={today}
          onClose={() => setChoosing(false)}
          onApply={(next) => {
            setChoosing(false);
            onChange(next);
          }}
        />
      )}
    </>
  );
}

function Chip({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      hitSlop={2}
      onPress={onPress}
      style={[
        styles.chip,
        checked
          ? { backgroundColor: colors.accentSoft, borderColor: colors.primary }
          : { backgroundColor: colors.card, borderColor: colors.border },
      ]}>
      <Text style={[styles.label, { color: checked ? colors.successText : colors.text, fontWeight: checked ? '600' : '400' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  label: { fontSize: 14 },
});
