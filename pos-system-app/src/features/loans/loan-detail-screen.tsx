import type { Loan } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { shortDay } from '@/features/expenses/format';
import { Notice } from '@/features/expenses/notice';
import { ApiClientError } from '@pos/api-client';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { DeleteLoan } from './delete-loan';
import { loanMoney } from './loan-draft';
import { useLoan } from './use-loans';

export function LoanDetailScreen() {
  return (
    <OwnerOnly>
      <FoundLoan />
    </OwnerOnly>
  );
}

function FoundLoan() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const loan = useLoan(id);
  if (loan.data) return <LoanDetail loan={loan.data} />;
  if (loan.isPending) {
    return (
      <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  const missing = loan.error instanceof ApiClientError && loan.error.status === 404;
  return missing ? (
    <MissingLoan />
  ) : (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        No se pudo cargar el préstamo. {failureOf(loan.error)}
      </Text>
      <Button title="Reintentar" loading={loan.isFetching} onPress={() => void loan.refetch()} />
    </View>
  );
}

export function MissingLoan() {
  const colors = useColors();
  return (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      <Text style={{ color: colors.textMuted }}>No encontramos este préstamo. Ábrelo desde la lista.</Text>
      <Button title="Ver préstamos" variant="outline" onPress={() => router.dismissTo('/loans')} />
    </View>
  );
}

const dayOnly = (day: string) => shortDay(day).slice(0, -5);

function Row({ label, first, children }: { label: string; first: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{children}</Text>
    </View>
  );
}

function LoanDetail({ loan }: { loan: Loan }) {
  const colors = useColors();
  const [deleting, setDeleting] = useState(false);
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const entry = loan.disbursement;
  const paid = loan.status === 'PAID';
  const subtitle = [
    loanMoney.format(loan.principal),
    entry ? `entró el ${dayOnly(entry.date)}` : 'sin entrada de dinero',
    'sin plan de cuotas',
  ].join(' · ');
  const rows: [string, string][] = [
    ['Prestado', loanMoney.format(loan.principal)],
    ['Capital pagado', loanMoney.format(loan.capitalPaid)],
    ...(loan.discounted > 0 ? [['Rebajas', loanMoney.format(loan.discounted)] as [string, string]] : []),
    ['Fecha', shortDay(loan.loanDate)],
    ['Entró al negocio', entry ? `${dayOnly(entry.date)} · ${entry.paymentMethod.name}` : 'No'],
    ...(entry && entry.deducted > 0
      ? [
          ['Te entregaron', loanMoney.format(entry.amount)] as [string, string],
          ['Descontado al desembolsar', loanMoney.format(entry.deducted)] as [string, string],
        ]
      : []),
    ...(loan.notes ? [['Nota', loan.notes] as [string, string]] : []),
  ];

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {loan.lender}
          </Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>{subtitle}</Text>
        </View>
        <View style={box}>
          <Text style={{ color: colors.textMuted }}>Capital que debes</Text>
          <Text style={[styles.amount, { color: colors.text }]}>{loanMoney.format(loan.outstanding)}</Text>
          <Text
            style={[
              styles.chip,
              paid
                ? { backgroundColor: colors.success, color: colors.successText }
                : { backgroundColor: colors.gold, color: colors.goldText },
            ]}>
            {paid ? 'Pagado' : 'Sin plan'}
          </Text>
        </View>
        <View style={box}>
          <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
            Cuotas
          </Text>
          <Text style={{ color: colors.textMuted }}>
            Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.
          </Text>
        </View>
        <View style={box}>
          {rows.map(([label, value], index) => (
            <Row key={label} label={label} first={index === 0}>
              {value}
            </Row>
          ))}
        </View>
        <Button title="Editar" variant="outline" onPress={() => router.push({ pathname: '/loans/edit/[id]', params: { id: loan.id } })} />
        {loan.canDelete ? (
          <Button title="Borrar préstamo" variant="danger" onPress={() => setDeleting(true)} />
        ) : (
          <Text style={{ color: colors.textMuted }}>Tiene pagos o rebajas: ya no se puede borrar, pero sí editar.</Text>
        )}
      </ScrollView>
      <Notice />
      {deleting && <DeleteLoan loan={loan} onClose={() => setDeleting(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  head: { gap: 2 },
  title: { fontSize: 24, fontWeight: '700' },
  small: { fontSize: 13 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  amount: { fontSize: 32, fontWeight: '700' },
  chip: {
    alignSelf: 'flex-start',
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 4,
  },
  section: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
  value: { flexShrink: 1, textAlign: 'right' },
});
