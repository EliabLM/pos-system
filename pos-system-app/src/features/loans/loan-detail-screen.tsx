import type { LoanDetail as LoanDetailData, LoanPayment } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { shortDay } from '@/features/expenses/format';
import { Notice } from '@/features/expenses/notice';
import { ApiClientError } from '@pos/api-client';
import { photosOf } from '@/features/purchases/receipt-photos';
import { useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { DeleteLoan } from './delete-loan';
import { DeleteLoanPayment } from './delete-loan-payment';
import { LoanAdjustmentSheet } from './loan-adjustment-sheet';
import type { AdjustmentKind } from './loan-adjustments';
import { LoanDiscountsCard } from './loan-discounts-card';
import { LoanMoreSheet, type MoreAction } from './loan-more-sheet';
import { UndoLoanAdjustment, type UndoTarget } from './undo-loan-adjustment';
import { loanMoney } from './loan-draft';
import { loanHeadline } from './loan-installments';
import { LoanInstallmentsCard } from './loan-installments-card';
import { LoanPlanSheet } from './loan-plan-sheet';
import { stamp } from './loan-plan-draft';
import { LoanPaymentSheet, type PaymentMode } from './loan-payment-sheet';
import { dayOnly, LoanPaymentsCard } from './loan-payments-card';
import { LoanPaymentReceiptsSheet, LoanReceiptsSheet } from './loan-receipts-sheets';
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

function Row({ label, first, children }: { label: string; first: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]}>{children}</Text>
    </View>
  );
}

function PaperRow({ loan, onPress }: { loan: LoanDetailData; onPress: () => void }) {
  const colors = useColors();
  const total = loan.receipts.length;
  const text = total > 0 ? photosOf(total) : 'Sin fotos';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Pagaré o contrato: ${total > 0 ? photosOf(total) : 'sin fotos'}`}
      onPress={onPress}
      style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <Text style={{ color: colors.textMuted }}>Pagaré</Text>
      <View style={styles.paper}>
        <SymbolView name={{ ios: 'photo', android: 'image', web: 'image' }} tintColor={colors.text} size={16} />
        <Text style={[styles.value, { color: colors.text }]}>{text}</Text>
      </View>
    </Pressable>
  );
}

function LoanDetail({ loan }: { loan: LoanDetailData }) {
  const colors = useColors();
  const receipts = useReceiptsEnabled();
  const [deleting, setDeleting] = useState(false);
  const [paying, setPaying] = useState<PaymentMode | null>(null);
  const [deletingPayment, setDeletingPayment] = useState<LoanPayment | null>(null);
  const [paymentReceipts, setPaymentReceipts] = useState<string | null>(null);
  const [paper, setPaper] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [more, setMore] = useState(false);
  const [adjusting, setAdjusting] = useState<AdjustmentKind | null>(null);
  const [undoing, setUndoing] = useState<UndoTarget | null>(null);
  const [today] = useState(() => dayKey(new Date()));
  const box = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const entry = loan.disbursement;
  const paid = loan.status === 'PAID';
  const plan = loan.plan;
  const subtitle = plan
    ? loanHeadline(loan, today)
    : [loanMoney.format(loan.principal), entry ? `entró el ${dayOnly(entry.date)}` : 'sin entrada de dinero', 'sin plan de cuotas'].join(
        ' · ',
      );
  const next = plan?.nextDue ?? null;
  const chips: { text: string; tone: 'bad' | 'warn' | 'good' | 'plain' }[] = paid
    ? [{ text: 'Pagado', tone: 'good' }]
    : !plan
      ? [{ text: 'Sin plan', tone: 'warn' }]
      : [
          plan.overdue > 0
            ? { text: `Vencido ${loanMoney.format(plan.overdue)}`, tone: 'bad' as const }
            : { text: 'Al día', tone: 'good' as const },
          ...(next && next.dueDate === today
            ? [{ text: `Hoy · ${loanMoney.format(next.pending)}`, tone: 'warn' as const }]
            : next && plan.overdue === 0
              ? [{ text: `Próxima: ${stamp(next.dueDate, today)} · ${loanMoney.format(next.pending)}`, tone: 'plain' as const }]
              : []),
        ];
  const byTone = {
    bad: { backgroundColor: colors.destructiveSoft, color: colors.destructive },
    warn: { backgroundColor: colors.gold, color: colors.goldText },
    good: { backgroundColor: colors.success, color: colors.successText },
    plain: { backgroundColor: colors.track, color: colors.text },
  };
  const installmentMode = plan !== null && plan.nextInstallment !== null;
  const rows: [string, string][] = [
    ['Prestado', loanMoney.format(loan.principal)],
    ['Capital pagado', loanMoney.format(loan.capitalPaid)],
    ['Intereses pagados', loanMoney.format(loan.interestPaid)],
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
          {plan && !paid && (
            <Text style={[styles.small, { color: colors.textMuted }]}>{`Falta con intereses: ${loanMoney.format(plan.remaining)}`}</Text>
          )}
          <View style={styles.chips}>
            {chips.map((chip) => (
              <Text key={chip.text} style={[styles.chip, byTone[chip.tone]]}>
                {chip.text}
              </Text>
            ))}
          </View>
        </View>
        <LoanInstallmentsCard
          plan={plan}
          installments={loan.installments}
          open={!paid}
          today={today}
          onEdit={() => setPlanning(true)}
        />
        <LoanDiscountsCard discounts={loan.discounts} onDelete={(discount) => setUndoing({ kind: 'discount', discount })} />
        <LoanPaymentsCard
          loan={loan}
          onEdit={(payment) => setPaying({ kind: 'edit', payment })}
          onReceipts={(payment) => setPaymentReceipts(payment.id)}
        />
        <View style={box}>
          {rows.map(([label, value], index) => (
            <Row key={label} label={label} first={index === 0}>
              {value}
            </Row>
          ))}
          {receipts && <PaperRow loan={loan} onPress={() => setPaper(true)} />}
        </View>
        <Button title="Editar" variant="outline" onPress={() => router.push({ pathname: '/loans/edit/[id]', params: { id: loan.id } })} />
        {loan.canDelete ? (
          <Button title="Borrar préstamo" variant="danger" onPress={() => setDeleting(true)} />
        ) : (
          <Text style={{ color: colors.textMuted }}>Tiene pagos o rebajas: ya no se puede borrar, pero sí editar.</Text>
        )}
      </ScrollView>
      <Notice />
      <View style={[styles.bar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
        <View style={styles.barButton}>
          <Button title="Más" variant="outline" disabled={paid} onPress={() => setMore(true)} />
        </View>
        <View style={styles.barButton}>
          <Button
            title={installmentMode ? 'Pagar cuota' : 'Registrar pago'}
            disabled={paid}
            onPress={() => setPaying({ kind: installmentMode ? 'installment' : 'new' })}
          />
        </View>
      </View>
      {paying && (
        <LoanPaymentSheet
          key={paying.kind === 'edit' ? paying.payment.id : paying.kind}
          loan={loan}
          mode={paying}
          onDelete={(payment) => {
            setPaying(null);
            if (payment.kind === 'PREPAYMENT') setUndoing({ kind: 'prepayment', payment });
            else setDeletingPayment(payment);
          }}
          onClose={() => setPaying(null)}
        />
      )}
      {deletingPayment && <DeleteLoanPayment loan={loan} payment={deletingPayment} onClose={() => setDeletingPayment(null)} />}
      {paymentReceipts && <LoanPaymentReceiptsSheet loan={loan} paymentId={paymentReceipts} onClose={() => setPaymentReceipts(null)} />}
      {paper && <LoanReceiptsSheet loan={loan} onClose={() => setPaper(false)} />}
      {more && (
        <LoanMoreSheet
          loan={loan}
          onClose={() => setMore(false)}
          onPick={(action: MoreAction) => {
            setMore(false);
            if (action === 'payOff') setPaying({ kind: 'payOff' });
            else if (action === 'plan') setPlanning(true);
            else setAdjusting(action);
          }}
        />
      )}
      {adjusting && <LoanAdjustmentSheet loan={loan} kind={adjusting} onClose={() => setAdjusting(null)} />}
      {undoing && <UndoLoanAdjustment loan={loan} target={undoing} onClose={() => setUndoing(null)} />}
      {planning && <LoanPlanSheet loan={loan} onClose={() => setPlanning(false)} />}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  section: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
  value: { flexShrink: 1, textAlign: 'right' },
  paper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bar: { flexDirection: 'row', gap: 12, padding: 12, borderTopWidth: 1 },
  barButton: { flex: 1 },
});
