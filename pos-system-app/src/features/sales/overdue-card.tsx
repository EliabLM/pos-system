import { StyleSheet, Text, View } from 'react-native';

import { money } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { overdueCountsText, type OverdueCardState, type OverdueSummary } from './overdue-summary';

const EXPLANATION =
  'Suma lo que falta por pagar de todas las vencidas con estos filtros, no solo las de esta lista. Es la misma cifra del aviso por correo.';

export function OverdueCard({
  summary,
  state,
  onRetry,
  retrying,
  storeName,
  ownStore,
}: {
  summary: OverdueSummary | null | undefined;
  state: OverdueCardState;
  onRetry: () => void;
  retrying: boolean;
  storeName?: string;
  ownStore: boolean;
}) {
  const colors = useColors();

  if (state === 'hidden') return null;

  if (state === 'error-list-ok') {
    return (
      <View style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text accessibilityRole="alert" style={[styles.noticeText, { color: colors.text }]}>
          No se pudo calcular el total vencido. La lista sí está al día.
        </Text>
        <Button title="Reintentar" variant="outline" loading={retrying} onPress={onRetry} />
      </View>
    );
  }

  if (state === 'empty') {
    return (
      <View style={[styles.empty, { backgroundColor: colors.track }]}>
        <Text style={{ color: colors.textMuted }}>
          <Text style={[styles.strong, { color: colors.text }]}>Nada vencido por cobrar</Text> con estos filtros.
        </Text>
      </View>
    );
  }

  const loading = state === 'loading' || !summary;
  const title = ownStore && storeName ? `Vencido por cobrar en ${storeName}` : 'Vencido por cobrar';
  const amount = summary ? money.format(summary.total) : '';

  return (
    <View
      accessible
      accessibilityLabel={`Vencido por cobrar: ${loading ? 'cargando' : amount}`}
      accessibilityState={{ busy: loading }}
      style={[styles.card, { backgroundColor: colors.destructiveWash, borderColor: colors.destructiveSoft }]}>
      <Text style={[styles.title, { color: colors.destructive }]}>{title}</Text>
      {loading ? (
        <View style={styles.skeleton}>
          <View style={[styles.bar, { backgroundColor: colors.destructiveSoft, width: 176, height: 32 }]} />
          <View style={[styles.bar, { backgroundColor: colors.destructiveSoft, width: 224, height: 14 }]} />
        </View>
      ) : (
        <>
          <Text style={[styles.total, { color: colors.destructive }]}>{amount}</Text>
          <Text style={[styles.counts, { color: colors.textMuted }]}>
            {overdueCountsText(summary, ownStore ? undefined : storeName)}
          </Text>
        </>
      )}
      <Text style={[styles.explanation, { color: colors.textMuted }]}>{EXPLANATION}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 4 },
  title: { fontSize: 14, fontWeight: '700' },
  total: { fontSize: 32, fontWeight: '700' },
  counts: { fontSize: 14 },
  explanation: { fontSize: 12, marginTop: 4 },
  skeleton: { gap: 8, marginVertical: 4 },
  bar: { borderRadius: 8 },
  notice: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 12 },
  noticeText: { fontSize: 14 },
  empty: { borderRadius: radius.card, paddingHorizontal: 12, paddingVertical: 10 },
  strong: { fontWeight: '600' },
});
