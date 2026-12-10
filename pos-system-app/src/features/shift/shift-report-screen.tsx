import { ApiClientError, unwrap } from '@pos/api-client';
import type { ShiftReport } from '@pos/dto-types';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { dateTime, money } from './format';

const cents = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 2 });

/** Pesos without cents unless the amount has them: an arqueo never rounds a descuadre away. */
const exact = (value: number) => (Number.isInteger(value) ? money : cents).format(value);

const MOVEMENT = { WITHDRAWAL: 'Retiro', DEPOSIT: 'Ingreso', REFUND: 'Devolución' } as const;

const useShiftReport = (id: string) =>
  useQuery({
    queryKey: ['shift', 'report', id],
    queryFn: () => unwrap(api.GET('/api/v1/shifts/{id}/report', { params: { path: { id } } })),
  });

export function ShiftReportScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const report = useShiftReport(id);

  if (report.isPending) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (report.isError) {
    // An answer of the API says why; anything else is the connection.
    const failure = report.error instanceof ApiClientError ? report.error.message : OFFLINE_MESSAGE;
    return (
      <View style={[styles.fill, styles.message, { backgroundColor: colors.page }]}>
        <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
          {failure}
        </Text>
        <Button title="Reintentar" loading={report.isFetching} onPress={() => void report.refetch()} />
      </View>
    );
  }
  return <Report report={report.data} />;
}

/** The close report, with the same data the web shows. */
function Report({ report }: { report: ShiftReport }) {
  const colors = useColors();
  const { shift, paymentTotals, movements, cancelledSales } = report;
  const balanced = shift.difference === 0;
  const verdict = balanced
    ? 'Cuadra'
    : `${shift.difference > 0 ? 'Sobrante' : 'Faltante'}: ${exact(Math.abs(shift.difference))}`;
  const muted = [styles.text, { color: colors.textMuted }];

  return (
    <ScrollView style={{ backgroundColor: colors.page }} contentContainerStyle={styles.content}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {shift.cashRegister.name} · {shift.store.name}
        </Text>
        <Text style={muted}>Responsable: {shift.openedBy.name}</Text>
        <Text style={muted}>Abierto: {dateTime.format(new Date(shift.openedAt))}</Text>
        {shift.closedAt && <Text style={muted}>Cerrado: {dateTime.format(new Date(shift.closedAt))}</Text>}
        {shift.forced && (
          <Text style={[styles.strong, { color: colors.destructive }]}>
            Cierre forzado por {shift.closedBy?.name ?? 'el propietario'}
          </Text>
        )}
        <Text style={[styles.verdict, { color: balanced ? colors.primary : colors.destructive }]}>{verdict}</Text>
      </View>

      <Section title="Arqueo">
        <Line label="Base" value={exact(shift.base)} />
        {shift.baseDifference !== null && shift.baseDifference !== 0 && shift.lastCountedCash !== null && (
          <>
            <Line label="Diferencia con el cierre anterior" value={exact(shift.baseDifference)} />
            <Text style={muted}>El cierre anterior dejó {exact(shift.lastCountedCash)}</Text>
          </>
        )}
        <Line label="Efectivo esperado" value={exact(shift.expectedCash)} />
        <Line label="Contado" value={exact(shift.countedCash)} />
        <Line label="Descuadre" value={exact(shift.difference)} />
        <Line label="Número de ventas" value={String(report.salesCount)} />
      </Section>

      <Section title="Cobros por medio de pago">
        {paymentTotals.length === 0 && <Text style={muted}>Sin cobros en este turno</Text>}
        {paymentTotals.map((payment) => (
          <Line
            key={payment.paymentMethodId}
            // Only cash is counted in the arqueo.
            label={payment.type === 'CASH' ? payment.name : `${payment.name} (informativo)`}
            value={exact(payment.total)}
          />
        ))}
      </Section>

      <Section title="Retiros, ingresos y devoluciones">
        {movements.length === 0 && <Text style={muted}>Sin retiros, ingresos ni devoluciones en este turno</Text>}
        {movements.map((movement) => (
          <Line
            key={movement.id}
            label={`${MOVEMENT[movement.type]}: ${movement.reason}`}
            detail={movement.createdBy.name}
            value={`${movement.type === 'DEPOSIT' ? '+' : '−'}${exact(movement.amount)}`}
          />
        ))}
      </Section>

      <Section title="Ventas anuladas">
        {cancelledSales.length === 0 && <Text style={muted}>Sin ventas anuladas en este turno</Text>}
        {cancelledSales.map((sale) => (
          <Line
            key={sale.id}
            label={sale.afterClose ? `${sale.saleNumber} (anulada después del cierre)` : sale.saleNumber}
            value={exact(sale.total)}
          />
        ))}
      </Section>

      <Section title="Nota del cierre">
        <Text style={[styles.text, { color: colors.text }]}>{shift.closingNote || 'Sin nota'}</Text>
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.strong, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Line({ label, value, detail }: { label: string; value: string; detail?: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={styles.line}>
      <View style={styles.label}>
        <Text style={[styles.text, { color: colors.textMuted }]}>{label}</Text>
        {detail && <Text style={[styles.detail, { color: colors.textMuted }]}>{detail}</Text>}
      </View>
      <Text style={[styles.strong, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 24, gap: 16 },
  content: { padding: 16, gap: 12 },
  heading: { gap: 4 },
  title: { fontSize: 20, fontWeight: '600' },
  verdict: { fontSize: 17, fontWeight: '600', marginTop: 4 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  label: { flex: 1, gap: 2 },
  text: { fontSize: 14 },
  detail: { fontSize: 12 },
  strong: { fontSize: 15, fontWeight: '500' },
});
