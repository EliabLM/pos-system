import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import {
  dayLabel,
  FIRST_MONTH,
  monthGrid,
  monthTitle,
  rangeProblem,
  readRange,
  shiftMonth,
  type ReportDays,
} from './report-range';

type Edge = 'from' | 'to';

const WEEKDAYS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'];
const EDGES: readonly { edge: Edge; label: string }[] = [
  { edge: 'from', label: 'Desde' },
  { edge: 'to', label: 'Hasta' },
];

interface RangeSheetProps {
  initial: ReportDays;
  today: string;
  onApply: (days: ReportDays) => void;
  onClose: () => void;
}

export function RangeSheet({ initial, today, onApply, onClose }: RangeSheetProps) {
  const colors = useColors();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState<string | null>(initial.to);
  const [edge, setEdge] = useState<Edge>('from');
  const [month, setMonth] = useState(initial.to.slice(0, 7));

  const pick = (day: string) => {
    if (edge === 'from' || day < from) {
      setFrom(day);
      if (edge === 'to' || (to && to < day)) setTo(null);
      setEdge('to');
    } else {
      setTo(day);
    }
  };

  const problem = to && rangeProblem({ from, to });
  const end = to ?? from;
  const value = { from: dayLabel(from), to: to ? dayLabel(to) : 'Escoge el día' };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Escoger fechas
            </Text>
            <View style={styles.row}>
              {EDGES.map(({ edge: which, label }) => (
                <Pressable
                  key={which}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}: ${value[which]}`}
                  accessibilityState={{ selected: edge === which }}
                  onPress={() => setEdge(which)}
                  style={[styles.edge, { borderColor: edge === which ? colors.primary : colors.border }]}>
                  <Text style={[styles.edgeLabel, { color: colors.textMuted }]}>{label}</Text>
                  <Text style={[styles.edgeValue, { color: colors.text }]}>{value[which]}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.month}>
              <MonthStep
                label="Mes anterior"
                sign="‹"
                disabled={month <= FIRST_MONTH}
                onPress={() => setMonth(shiftMonth(month, -1))}
              />
              <Text accessibilityLiveRegion="polite" style={[styles.monthTitle, { color: colors.text }]}>
                {monthTitle(month)}
              </Text>
              <MonthStep
                label="Mes siguiente"
                sign="›"
                disabled={month >= today.slice(0, 7)}
                onPress={() => setMonth(shiftMonth(month, 1))}
              />
            </View>

            <View style={styles.grid}>
              {WEEKDAYS.map((name) => (
                <Text key={name} style={[styles.cell, styles.weekday, { color: colors.textMuted }]}>
                  {name}
                </Text>
              ))}
              {monthGrid(month).map((day) => (
                <Day
                  key={day}
                  day={day}
                  outside={!day.startsWith(month)}
                  disabled={day > today}
                  chosen={day === from || day === to}
                  between={day > from && day < end}
                  onPress={() => pick(day)}
                />
              ))}
            </View>

            <Text style={[styles.hint, { color: problem ? colors.destructive : colors.textMuted }]}>
              {problem || 'No se pueden escoger días después de hoy. Días de Colombia.'}
            </Text>
          </ScrollView>
          <View style={styles.row}>
            <Button title="Cancelar" variant="outline" onPress={onClose} />
            <View style={styles.grow}>
              <Button
                title={to ? `Ver ${readRange({ from, to }, ' al ')}` : 'Escoge el día final'}
                disabled={!to || Boolean(problem)}
                onPress={() => to && onApply({ from, to })}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function MonthStep({ label, sign, disabled, onPress }: { label: string; sign: string; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.step}>
      <Text style={[styles.sign, { color: disabled ? colors.border : colors.text }]}>{sign}</Text>
    </Pressable>
  );
}

interface DayProps {
  day: string;
  outside: boolean;
  disabled: boolean;
  chosen: boolean;
  between: boolean;
  onPress: () => void;
}

function Day({ day, outside, disabled, chosen, between, onPress }: DayProps) {
  const colors = useColors();
  const number = Number(day.slice(8, 10));
  if (outside) {
    return (
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.cell}>
        <Text style={[styles.number, styles.faded, { color: colors.textMuted }]}>{number}</Text>
      </View>
    );
  }
  const color = chosen ? colors.primaryText : between ? colors.successText : disabled ? colors.textMuted : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dayLabel(day)}
      accessibilityState={{ disabled, selected: chosen || between }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.cell,
        between && { backgroundColor: colors.accentSoft },
        chosen && { backgroundColor: colors.primary, borderRadius: radius.control },
      ]}>
      <Text style={[styles.number, disabled && styles.faded, { color, fontWeight: chosen ? '700' : '400' }]}>{number}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '92%',
    gap: 12,
    padding: 16,
    paddingBottom: 32,
    borderWidth: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  content: { gap: 12 },
  title: { fontSize: 18, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 10 },
  grow: { flex: 1 },
  edge: { flex: 1, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  edgeLabel: { fontSize: 12 },
  edgeValue: { fontSize: 15, fontWeight: '600' },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthTitle: { fontSize: 15, fontWeight: '600' },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sign: { fontSize: 26 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  weekday: { minHeight: 28, fontSize: 12, textAlign: 'center' },
  number: { fontSize: 14 },
  faded: { opacity: 0.5 },
  hint: { fontSize: 12, lineHeight: 18 },
});
