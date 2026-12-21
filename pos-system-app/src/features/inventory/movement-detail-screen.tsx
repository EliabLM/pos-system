import type { StockMovementDetail } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { DeleteMovement } from './delete-movement';
import { changeOf, momentOf, referenceOf, signed, units } from './format';
import { TypeBadge, useChangeColor } from './type-badge';
import { useMovement } from './use-movements';

export function MovementDetailScreen() {
  return (
    <OwnerOnly>
      <LoadedMovement />
    </OwnerOnly>
  );
}

function LoadedMovement() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const movement = useMovement(id);

  if (movement.data) return <MovementDetail movement={movement.data} />;
  return (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      {movement.error ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(movement.error)}
          </Text>
          <Button title="Reintentar" loading={movement.isFetching} onPress={() => void movement.refetch()} />
          <Button title="Ver movimientos" variant="outline" onPress={() => router.dismissTo('/inventory')} />
        </>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
    </View>
  );
}

function MovementDetail({ movement }: { movement: StockMovementDetail }) {
  const colors = useColors();
  const colorOf = useChangeColor();
  const [deleting, setDeleting] = useState(false);
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const change = changeOf(movement);
  const rows = [
    ['Fecha y hora', momentOf(movement)],
    ['Realizado por', movement.user?.name ?? 'Sistema'],
    ...(movement.type === 'ADJUSTMENT' ? [['Cantidad contada', `${movement.quantity} ${units(movement.quantity)}`]] : []),
    ['Referencia', referenceOf(movement)],
  ];
  const stocks = [
    { label: 'Stock anterior', value: `${movement.previousStock}`, color: colors.text },
    { label: 'Cantidad movida', value: signed(change), color: colorOf(movement) },
    { label: 'Stock nuevo', value: `${movement.newStock}`, color: colors.text },
  ];
  const saleId = movement.source?.type === 'sale' ? movement.source.id : null;

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={box}>
          <View style={styles.badge}>
            <TypeBadge type={movement.type} />
          </View>
          <Text style={[styles.name, { color: colors.text }]}>{movement.product.name}</Text>
          <View style={styles.stocks}>
            {stocks.map((stock, index) => (
              <Fragment key={stock.label}>
                {index > 0 && <Text style={{ color: colors.textMuted }}>→</Text>}
                <View accessible accessibilityLabel={`${stock.label} ${stock.value}`} style={styles.stock}>
                  <Text style={[styles.stockLabel, { color: colors.textMuted }]}>{stock.label}</Text>
                  <Text style={[styles.stockValue, { color: stock.color }]}>{stock.value}</Text>
                </View>
              </Fragment>
            ))}
          </View>
        </View>
        <View style={box}>
          {rows.map(([label, value], index) => (
            <View
              key={label}
              style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
              <Text style={{ color: colors.textMuted }}>{label}</Text>
              <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
            </View>
          ))}
          <View style={[styles.reason, { borderTopColor: colors.border }]}>
            <Text style={{ color: colors.textMuted }}>Razón del movimiento</Text>
            <Text style={{ color: colors.text }}>{movement.reason ?? '—'}</Text>
          </View>
        </View>
        {saleId && (
          <Button
            title="Ver la venta"
            variant="outline"
            onPress={() => router.push({ pathname: '/sales/[id]', params: { id: saleId } })}
          />
        )}
        {movement.deletion.allowed ? (
          <>
            <Button title="Borrar movimiento" variant="danger" onPress={() => setDeleting(true)} />
            <Text style={{ color: colors.textMuted }}>
              Es el último movimiento del producto y se registró a mano: al borrarlo, el stock vuelve a{' '}
              {movement.previousStock}.
            </Text>
          </>
        ) : (
          <Text style={{ color: colors.textMuted }}>{movement.deletion.reason}</Text>
        )}
      </ScrollView>
      {deleting && <DeleteMovement movement={movement} onClose={() => setDeleting(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  badge: { alignSelf: 'flex-start' },
  name: { fontSize: 18, fontWeight: '700' },
  stocks: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 8 },
  stock: { flex: 1, alignItems: 'center', gap: 2 },
  stockLabel: { fontSize: 12, textAlign: 'center' },
  stockValue: { fontSize: 20, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
  value: { flexShrink: 1, textAlign: 'right' },
  reason: { borderTopWidth: 1, paddingTop: 8, gap: 4 },
});
