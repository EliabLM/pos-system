import { useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Choice } from '@/features/sell/controls';
import { failureOf } from '@/features/shift/failure';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { THEMES } from './format';
import { ASSISTANT, NO_FILTERS, usePeople, type AuditFilters } from './use-audit';

const toText = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

export function AuditFiltersSheet({
  value,
  onApply,
  onClose,
}: {
  value: AuditFilters;
  onApply: (value: AuditFilters) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const people = usePeople();
  const [theme, setTheme] = useState(value.theme);
  const [who, setWho] = useState(value.who);
  const [from, setFrom] = useState(toText(value.from));
  const [to, setTo] = useState(toText(value.to));

  const fromDay = parseDay(from);
  const toDay = parseDay(to);
  const unfinished = (from !== '' && !fromDay) || (to !== '' && !toDay);
  const reversed = Boolean(fromDay && toDay && toDay < fromDay);

  const dateField = (label: string, text: string, onChange: (text: string) => void) => (
    <View style={styles.date}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        placeholderTextColor={colors.textMuted}
        value={text}
        onChangeText={onChange}
        style={[styles.input, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}
      />
    </View>
  );

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={[styles.fill, { backgroundColor: colors.page }]}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Filtros
          </Text>

          <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
            Fechas
          </Text>
          <View style={styles.dates}>
            {dateField('Desde', from, setFrom)}
            {dateField('Hasta', to, setTo)}
          </View>
          {unfinished && <Text style={{ color: colors.textMuted }}>Escribe la fecha como DD/MM/AAAA</Text>}
          {reversed && <Text style={{ color: colors.destructive }}>«Desde» no puede ser después de «Hasta»</Text>}

          <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
            Sobre qué
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Sobre qué" style={styles.choices}>
            <Choice label="Todo" checked={theme === null} onPress={() => setTheme(null)} />
            {THEMES.map((option) => (
              <Choice
                key={option.value}
                label={option.label}
                checked={theme === option.value}
                onPress={() => setTheme(option.value)}
              />
            ))}
          </View>

          <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
            Quién
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Quién" style={styles.choices}>
            <Choice label="Todos" checked={who === null} onPress={() => setWho(null)} />
            <Choice label="El asistente" checked={who === ASSISTANT} onPress={() => setWho(ASSISTANT)} />
            {people.data?.map((person) => (
              <Choice
                key={person.id}
                label={person.status === 'DELETED' ? `${person.name} (dado de baja)` : person.name}
                checked={who === person.id}
                onPress={() => setWho(person.id)}
              />
            ))}
          </View>
          {people.isPending && <ActivityIndicator color={colors.primary} />}
          {people.error && !people.data && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(people.error)}
              </Text>
              <Button title="Reintentar" variant="outline" onPress={() => void people.refetch()} />
            </>
          )}
        </ScrollView>
        <View style={[styles.actions, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <Button
            title="Aplicar"
            onPress={() => {
              if (!unfinished && !reversed) onApply({ theme, who, from: fromDay, to: toDay });
            }}
          />
          <Button title="Quitar filtros" variant="outline" onPress={() => onApply(NO_FILTERS)} />
          <Button title="Cerrar" variant="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  section: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  dates: { flexDirection: 'row', gap: 12 },
  date: { flex: 1, gap: 4 },
  input: { borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { borderTopWidth: 1, padding: 16, gap: 8, width: '100%', maxWidth: 432, alignSelf: 'center' },
});
