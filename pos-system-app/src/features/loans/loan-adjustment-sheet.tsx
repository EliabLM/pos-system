import type { LoanDetail, LoanPayment } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { Aside, FormSheet, TextField } from '@/features/purchases/form-sheet';
import { ReceiptField, ReceiptTile } from '@/features/purchases/receipt-field';
import { failedUploadText } from '@/features/purchases/receipt-photos';
import { useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';
import { preferredMethod } from './loan-installments';
import {
  adjustmentErrors,
  adjustmentRequest,
  emptyAdjustmentDraft,
  leftAfter,
  remainingPlanDraft,
  type AdjustmentDraft,
  type AdjustmentKind,
} from './loan-adjustments';
import { PlanFields } from './loan-plan-fields';
import { checkPlan, NO_PLAN_ERRORS, type PlanDraft } from './loan-plan-draft';
import { RECEIPT_HINT } from './loan-payment-sheet';
import { rereadLoan, useLoanReceiptPhotos, useRecordLoanDiscount, useRecordLoanPrepayment } from './use-loans';

const cents = (value: number) => Math.round(value * 100);

function overdueCount(loan: LoanDetail): number {
  const plan = loan.plan;
  if (!plan || plan.overdue <= 0 || plan.installmentAmount <= 0) return 0;
  return Math.ceil(cents(plan.overdue) / cents(plan.installmentAmount));
}

function planIntro(loan: LoanDetail, left: number, kind: AdjustmentKind): string {
  const owed = `Debes ${loanMoney.format(left)}.`;
  if (kind === 'discount') return owed;
  const overdue = overdueCount(loan);
  return overdue === 0
    ? `Reemplaza las cuotas sin pagar. ${owed} Empieza en la próxima cuota sin pagar.`
    : `Reemplaza las cuotas sin pagar. ${owed} Empieza en la más vieja sin pagar, para que el atraso no se borre.`;
}

export const adjustmentSavedText = (kind: AdjustmentKind, amount: number, loan: Pick<LoanDetail, 'outstanding' | 'status'>): string => {
  const saved = `${kind === 'prepayment' ? 'Abono' : 'Rebaja'} de ${loanMoney.format(amount)} guardad${kind === 'prepayment' ? 'o' : 'a'}.`;
  return loan.status === 'PAID' ? `${saved} El préstamo quedó pagado.` : `${saved} Capital que debes: ${loanMoney.format(loan.outstanding)}.`;
};

export function LoanAdjustmentSheet({ loan, kind, onClose }: { loan: LoanDetail; kind: AdjustmentKind; onClose: () => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const prepayment = kind === 'prepayment';
  const methods = usePaymentMethods();
  const prepay = useRecordLoanPrepayment(loan.id);
  const discount = useRecordLoanDiscount(loan.id);
  const write = prepayment ? prepay : discount;
  const photos = useLoanReceiptPhotos();
  const withReceipts = useReceiptsEnabled() && prepayment;
  const [created, setCreated] = useState<LoanPayment | null>(null);
  const locked = write.locked || photos.uploading;
  useLeaveWarning(locked);

  const [draft, setDraft] = useState<AdjustmentDraft>(() => emptyAdjustmentDraft(today));
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(() => (loan.plan ? remainingPlanDraft(loan.plan, loan.outstanding, today) : null));
  const [planTouched, setPlanTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const options = (methods.data ?? []).filter((method) => method.type !== 'CREDIT').map((method) => ({ value: method.id, label: method.name }));
  const filled: AdjustmentDraft = {
    ...draft,
    paymentMethodId: draft.paymentMethodId || (prepayment ? preferredMethod(loan, options.map((option) => ({ id: option.value }))) : ''),
  };
  const amount = parseAmount(draft.amount);
  const amountValid = amount !== null && amount > 0;
  const left = leftAfter(loan.outstanding, draft.amount);
  const asksPlan = loan.plan !== null && left > 0 && planDraft !== null;
  const errors = adjustmentErrors(filled, kind, loan.outstanding, today);
  const planCheck = asksPlan && planDraft ? checkPlan(planDraft, left, loan.loanDate) : { errors: NO_PLAN_ERRORS, request: null };
  const valid = Object.values(errors).every((error) => error === null) && (!asksPlan || planCheck.request !== null);
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);

  const change = (changes: Partial<AdjustmentDraft>) => {
    if (locked) return;
    write.reset();
    setDraft((current) => ({ ...current, ...changes }));
  };

  function changeAmount(typed: string) {
    change({ amount: typed });
    if (loan.plan && !planTouched) setPlanDraft(remainingPlanDraft(loan.plan, leftAfter(loan.outstanding, typed), today));
  }

  function save() {
    setSubmitted(true);
    if (!valid || locked) return;
    const plan = asksPlan ? planCheck.request : null;
    if (prepayment) {
      prepay.mutate(adjustmentRequest(filled, 'prepayment', plan), {
        onSuccess: async ({ payment, loan: after }) => {
          announce(adjustmentSavedText('prepayment', payment.amount, after));
          if (!withReceipts || photos.count === 0) return onClose();
          setCreated(payment);
          if ((await photos.send([{ loanId: loan.id, paymentId: payment.id }], photos.unsent)) === 0) onClose();
        },
      });
      return;
    }
    discount.mutate(adjustmentRequest(filled, 'discount', plan), {
      onSuccess: ({ discount: saved, loan: after }) => {
        announce(adjustmentSavedText('discount', saved.amount, after));
        onClose();
      },
    });
  }

  const tiles = photos.photos.map((photo, position) => (
    <ReceiptTile
      key={photo.id}
      id={photo.id}
      source={{ uri: photo.uri }}
      imageLabel={`Foto ${position + 1}`}
      state={photo.state}
      onRemove={locked || created ? undefined : { label: `Quitar foto ${position + 1}`, press: () => photos.remove(photo.id) }}
    />
  ));

  if (created && photos.failed > 0) {
    const retry = async () => {
      if ((await photos.send([{ loanId: loan.id, paymentId: created.id }], photos.unsent)) === 0) onClose();
    };
    return (
      <FormSheet title="Abono registrado" locked={photos.uploading} onClose={onClose}>
        <View style={[styles.banner, { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }]}>
          <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 14 }}>
            <Text style={styles.bold}>{failedUploadText(photos.failed)}</Text> Revisa tu conexión y reintenta solo la foto; el abono no se repite.
          </Text>
        </View>
        <ReceiptField title="Foto del recibo" hint={RECEIPT_HINT} count={photos.count} tiles={tiles} disabled canAdd={false} onAdd={() => undefined} />
        <Button title={photos.uploading ? 'Reintentando…' : 'Reintentar la foto'} loading={photos.uploading} onPress={() => void retry()} />
        <Button title="Ahora no" variant="outline" disabled={photos.uploading} onPress={onClose} />
      </FormSheet>
    );
  }

  const failure = write.isError ? failureOf(write.error) : null;
  const submitTitle = write.isPending
    ? 'Guardando...'
    : prepayment
      ? amountValid
        ? `Abonar ${loanMoney.format(amount)}`
        : 'Abonar'
      : 'Registrar rebaja';

  return (
    <FormSheet title={prepayment ? 'Abonar a capital' : 'Registrar rebaja'} locked={locked} onClose={onClose}>
      <TextField
        label={prepayment ? 'Monto del abono' : 'Monto'}
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!locked}
        value={draft.amount}
        onChangeText={changeAmount}
        error={shown('amount')}
        hint={`${prepayment ? 'Todo va a capital.' : 'Baja el capital.'} Máximo ${loanMoney.format(loan.outstanding)}.`}
      />
      {prepayment ? (
        <View style={styles.pair}>
          <View style={styles.half}>
            <TextField
              label="Fecha"
              required
              keyboardType="numbers-and-punctuation"
              placeholder="DD/MM/AAAA"
              editable={!locked}
              value={draft.paymentDate}
              onChangeText={(paymentDate) => change({ paymentDate })}
              error={shown('paymentDate')}
            />
          </View>
          <View style={styles.half}>
            <SelectField
              label="Medio de pago"
              required
              placeholder="Escoge"
              value={filled.paymentMethodId}
              onChange={(paymentMethodId) => change({ paymentMethodId })}
              disabled={locked}
              invalid={!!shown('paymentMethodId')}
              options={options}
            />
            {shown('paymentMethodId') && (
              <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>
                {shown('paymentMethodId')}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <>
          <TextField
            label="Motivo"
            required
            maxLength={500}
            placeholder="Ej.: me perdonó una parte por pagar puntual"
            editable={!locked}
            value={draft.reason}
            onChangeText={(reason) => change({ reason })}
            error={shown('reason')}
          />
          <TextField
            label="Fecha"
            required
            keyboardType="numbers-and-punctuation"
            placeholder="DD/MM/AAAA"
            editable={!locked}
            value={draft.paymentDate}
            onChangeText={(paymentDate) => change({ paymentDate })}
            error={shown('paymentDate')}
          />
          <Aside>No es un pago: no sale plata y no cuenta como ganancia.</Aside>
        </>
      )}
      {asksPlan && planDraft && (
        <View style={[styles.plan, { borderTopColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.planTitle, { color: colors.text }]}>
            {prepayment ? 'Plan después del abono' : 'Plan después de la rebaja'}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 14 }}>{planIntro(loan, left, kind)}</Text>
          <PlanFields
            draft={planDraft}
            onChange={(next) => {
              if (locked) return;
              write.reset();
              setPlanTouched(true);
              setPlanDraft(next);
            }}
            principal={left}
            loanDate={loan.loanDate}
            errors={submitted ? planCheck.errors : NO_PLAN_ERRORS}
            today={today}
            disabled={locked}
            withNone={false}
            after={prepayment ? 'full' : 'short'}
          />
        </View>
      )}
      {loan.plan && amountValid && left === 0 && (
        <Text style={{ color: colors.textMuted, fontSize: 14 }}>
          El capital queda en cero: el préstamo pasa a «Pagados» y no lleva plan.
        </Text>
      )}
      {withReceipts && (
        <ReceiptField
          title="Foto del recibo"
          hint={RECEIPT_HINT}
          count={photos.count}
          tiles={tiles}
          disabled={locked}
          onAdd={(uri) => photos.add(uri)}
        />
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {write.inDoubt ? (
        <InDoubt write={write} review="los pagos del préstamo" reread={() => rereadLoan(loan.id)} onDiscarded={onClose} />
      ) : (
        <Button title={submitTitle} loading={write.isPending || photos.uploading} onPress={save} />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 10, padding: 12 },
  bold: { fontWeight: '700' },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  plan: { gap: 10, borderTopWidth: 1, paddingTop: 14 },
  planTitle: { fontSize: 17, fontWeight: '700' },
});
