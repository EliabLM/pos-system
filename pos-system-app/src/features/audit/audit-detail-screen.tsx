import type { AuditLogDetail } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { dateTime, eventLabelOf, whoOf } from './format';
import { OwnerOnly } from './owner-only';
import { useAuditLog } from './use-audit';

const LINKS = { sale: 'Ver la venta', product: 'Ver el producto', purchase: 'Ver la compra' } as const;

function open(link: NonNullable<AuditLogDetail['link']>) {
  if (link.type === 'sale') router.push({ pathname: '/sales/[id]', params: { id: link.id } });
  else if (link.type === 'product') router.push({ pathname: '/products/[id]', params: { id: link.id } });
  else router.push({ pathname: '/purchases/[id]', params: { id: link.id } });
}

export function AuditDetailScreen() {
  return (
    <OwnerOnly>
      <Detail />
    </OwnerOnly>
  );
}

function Detail() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const log = useAuditLog(id);

  if (log.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!log.data) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {log.error ? failureOf(log.error) : 'No se pudo cargar el registro'}
        </Text>
        <Button title="Reintentar" loading={log.isFetching} onPress={() => void log.refetch()} />
      </View>
    );
  }
  const entry = log.data;

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {eventLabelOf(entry)}
      </Text>
      <Text style={{ color: colors.textMuted }}>{dateTime.format(new Date(entry.createdAt))}</Text>
      <Card>
        <Text style={{ color: colors.textMuted }}>Quién</Text>
        <Text style={[styles.value, { color: colors.text }]}>{whoOf(entry)}</Text>
        {entry.themeLabel && (
          <>
            <Text style={{ color: colors.textMuted }}>Sobre qué</Text>
            <Text style={[styles.value, { color: colors.text }]}>{entry.themeLabel}</Text>
          </>
        )}
        {entry.description !== '' && <Text style={{ color: colors.text }}>{entry.description}</Text>}
      </Card>
      {entry.link && (
        <Button
          title={`${LINKS[entry.link.type]} ${entry.link.label}`}
          accessibilityLabel={`${LINKS[entry.link.type]} ${entry.link.label}`}
          variant="outline"
          onPress={() => entry.link && open(entry.link)}
        />
      )}
      <Changes changes={entry.changes} />
    </ScrollView>
  );
}

function Changes({ changes }: { changes: AuditLogDetail['changes'] }) {
  const colors = useColors();
  if (changes.length === 0) {
    return <Text style={{ color: colors.textMuted }}>Este registro no guardó datos de lo que cambió.</Text>;
  }
  const created = changes.every((change) => change.before === null);
  const removed = changes.every((change) => change.after === null);

  return (
    <View style={styles.changes}>
      <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
        {created ? 'Datos guardados' : removed ? 'Datos que tenía' : 'Qué cambió'}
      </Text>
      {changes.map((change) => (
        <View
          key={change.field}
          accessibilityLabel={change.label}
          style={[styles.change, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.value, { color: colors.text }]}>{change.label}</Text>
          {created || removed ? (
            <Text style={{ color: colors.text }}>{(created ? change.after : change.before) ?? '—'}</Text>
          ) : (
            <>
              <Text style={{ color: colors.textMuted }}>Antes</Text>
              <Text style={{ color: colors.text }}>{change.before ?? '—'}</Text>
              <Text style={{ color: colors.textMuted }}>Después</Text>
              <Text style={{ color: colors.text }}>{change.after ?? '—'}</Text>
            </>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 432, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '600' },
  value: { fontSize: 15, fontWeight: '600' },
  section: { fontSize: 16, fontWeight: '600' },
  changes: { gap: 8 },
  change: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 4 },
});
