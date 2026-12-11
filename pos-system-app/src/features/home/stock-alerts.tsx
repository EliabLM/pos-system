import type { DashboardStockAlerts } from '@pos/dto-types';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors, type Colors } from '@/ui/theme';

type StockAlert = DashboardStockAlerts['data'][number];
type Severity = StockAlert['severity'];

/** How many show before «Ver las N alertas». */
const SHOWN = 5;

/** The names the web gives each severity. */
const SEVERITY_LABELS: Record<Severity, string> = { critical: 'Crítico', warning: 'Urgente', info: 'Advertencia' };
const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

/** Out of stock is already over; one that did not sell has no date and goes last. */
const daysLeft = (alert: StockAlert) =>
  alert.currentStock === 0 ? 0 : (alert.daysUntilStockout ?? Number.MAX_SAFE_INTEGER);

/** The most severe first and, within each severity, the one that runs out sooner. */
const mostUrgentFirst = (alerts: StockAlert[]) =>
  [...alerts].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || daysLeft(a) - daysLeft(b));

function whenItRunsOut({ currentStock, daysUntilStockout: days }: StockAlert) {
  if (currentStock === 0) return 'Sin unidades para vender';
  if (days === null) return 'Sin ventas en los últimos 30 días';
  if (days === 0) return 'Se agota hoy';
  return days === 1 ? 'Se agota en 1 día' : `Se agota en ${days} días`;
}

/** The products at or under their minimum stock; each one opens its detail. */
export function StockAlerts({ alerts }: { alerts: StockAlert[] }) {
  const colors = useColors();
  const [all, setAll] = useState(false);
  const sorted = mostUrgentFirst(alerts);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Alertas de stock
        </Text>
        {alerts.length > 0 && (
          <Text style={[styles.count, { color: colors.textMuted }]}>
            {alerts.length === 1 ? '1 alerta' : `${alerts.length} alertas`}
          </Text>
        )}
      </View>
      {alerts.length === 0 && (
        <Text style={[styles.empty, { color: colors.textMuted }]}>Ningún producto está en su stock mínimo.</Text>
      )}
      {(all ? sorted : sorted.slice(0, SHOWN)).map((alert) => (
        <AlertRow key={alert.productId} alert={alert} />
      ))}
      {alerts.length > SHOWN && (
        <Button title={all ? 'Ver menos' : `Ver las ${alerts.length} alertas`} variant="outline" onPress={() => setAll(!all)} />
      )}
    </View>
  );
}

const severityStyle = (severity: Severity, colors: Colors) =>
  ({
    critical: { backgroundColor: colors.destructive, color: colors.destructiveText, borderColor: colors.destructive },
    warning: { backgroundColor: colors.warning, color: colors.warningText, borderColor: colors.warning },
    info: { backgroundColor: colors.page, color: colors.text, borderColor: colors.border },
  })[severity];

function AlertRow({ alert }: { alert: StockAlert }) {
  const colors = useColors();
  const out = alert.currentStock === 0;
  const label = SEVERITY_LABELS[alert.severity];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${alert.productName}, ${label}, ${out ? 'agotado' : `${alert.currentStock} en stock`}`}
      onPress={() => router.push({ pathname: '/products/[id]', params: { id: alert.productId, from: 'home' } })}
      style={[styles.row, { borderColor: colors.border }]}>
      {alert.productImage ? (
        <Image source={{ uri: alert.productImage }} contentFit="cover" style={[styles.thumbnail, { backgroundColor: colors.page }]} />
      ) : (
        <View style={[styles.thumbnail, styles.placeholder, { backgroundColor: colors.page }]}>
          <Text style={[styles.initial, { color: colors.textMuted }]}>{alert.productName.charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={styles.details}>
        <Text numberOfLines={2} style={[styles.name, { color: colors.text }]}>
          {alert.productName}
        </Text>
        <Text style={[styles.stock, { color: colors.textMuted }]}>
          {`${out ? 'Agotado' : `${alert.currentStock} en stock`} · mínimo ${alert.minStock}`}
        </Text>
        <View style={styles.when}>
          <Text style={[styles.badge, severityStyle(alert.severity, colors)]}>{label}</Text>
          <Text style={[styles.days, { color: colors.text }]}>{whenItRunsOut(alert)}</Text>
        </View>
      </View>
      <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4 },
  title: { fontSize: 16, fontWeight: '600' },
  count: { fontSize: 13 },
  empty: { fontSize: 14, paddingVertical: 12, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingVertical: 10, paddingHorizontal: 4 },
  thumbnail: { width: 40, height: 40, borderRadius: radius.control },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 16, fontWeight: '600' },
  details: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  stock: { fontSize: 13, fontVariant: ['tabular-nums'] },
  when: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  badge: { fontSize: 12, fontWeight: '500', borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, overflow: 'hidden' },
  days: { fontSize: 13, fontWeight: '500' },
  chevron: { fontSize: 22 },
});
