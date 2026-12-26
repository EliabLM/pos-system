import type { LoanDetail, LoanPayment } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { Aside, FormSheet, TextField } from '@/features/purchases/form-sheet';
import { ReceiptField, ReceiptTile } from '@/features/purchases/receipt-field';
import { failedUploadText } from '@/features/purchases/receipt-photos';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { useColors } from '@/ui/theme';
import { typedAmount } from '@/features/expenses/format';
import { loanMoney } from './loan-draft';
import {
  coverFooter,
  coverLabel,
  hiddenCoversText,
  installmentProposal,
  nextInstallmentProposal,
  preferredMethod,
  shownCovers,
} from './loan-installments';
import {
  capitalText,
  checkPayment,
  emptyPaymentDraft,
  interestFromCapital,
  paymentChanges,
  paymentDraftOf,
  payOffTotal,
  savedPaymentText,
  type PaymentDraft,
} from './loan-payments';
import { rereadLoan, useLoanReceiptPhotos, useRecordLoanPayment, useUpdateLoanPayment } from './use-loans';

export type PaymentMode = { kind: 'new' } | { kind: 'installment' } | { kind: 'payOff' } | { kind: 'edit'; payment: LoanPayment };

interface LoanPaymentSheetProps {
  loan: LoanDetail;
  mode: PaymentMode;
  onDelete?: (payment: LoanPayment) => void;
  onClose: () => void;
}

export const RECEIPT_HINT = 'Hasta 3 fotos del recibo firmado. Son privadas.';

export function LoanPaymentSheet({ loan, mode, onDelete, onClose }: LoanPaymentSheetProps) {
  const colors = useColors();
  const today = dayKey(new Date());
  const editing = mode.kind === 'edit' ? mode.payment : null;
  const editingPrepayment = editing?.kind === 'PREPAYMENT';
  const payOff = mode.kind === 'payOff';
  const plan = mode.kind === 'installment' ? loan.plan : null;
  const planned = plan ? { principal: loan.principal, outstanding: loan.outstanding, interestPaid: loan.interestPaid, plan } : null;
  const proposalOf = (text: string) => {
    const amount = parseAmount(text);
    return planned && amount !== null && amount > 0 ? installmentProposal(planned, amount, today) : null;
  };
  const methods = usePaymentMethods();
  const record = useRecordLoanPayment(loan.id);
  const update = useUpdateLoanPayment(loan.id);
  const photos = useLoanReceiptPhotos();
  const withReceipts = useReceiptsEnabled() && !editing;
  const [created, setCreated] = useState<LoanPayment | null>(null);
  const locked = editing ? update.isPending : record.locked || photos.uploading;
  useLeaveWarning(record.locked || photos.uploading);

  const [draft, setDraft] = useState<PaymentDraft>(() => {
    if (editing) return paymentDraftOf(editing);
    const next = planned ? nextInstallmentProposal(planned, today) : null;
    if (next === null) return emptyPaymentDraft(today);
    const amount = typedAmount.format(next);
    return { ...emptyPaymentDraft(today), amount, interest: typedAmount.format(proposalOf(amount)?.interest ?? 0) };
  });
  const [capitalTyped, setCapitalTyped] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const room = loan.outstanding + (editing?.capital ?? 0);
  const proposedMethod = planned
    ? preferredMethod(
        loan,
        (methods.data ?? []).filter((method) => method.type !== 'CREDIT'),
      )
    : '';
  const filled: PaymentDraft = { ...draft, paymentMethodId: draft.paymentMethodId || proposedMethod };
  const { errors, request } = checkPayment(filled, { room, today, payOff });
  const proposal = proposalOf(draft.amount);
  const paysOff = request !== null && Math.round((request.amount - (request.interest ?? 0)) * 100) >= Math.round(loan.outstanding * 100);
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);
  const write = editing ? update : record;
  const total = payOff ? payOffTotal(loan.outstanding, parseAmount(draft.interest) ?? 0) : parseAmount(draft.amount);

  const active = (methods.data ?? []).map((method) => ({ value: method.id, label: method.name }));
  const keptInactive = editing && methods.data && !active.some((option) => option.value === editing.paymentMethod.id);
  const options = keptInactive
    ? [{ value: editing.paymentMethod.id, label: `${editing.paymentMethod.name} (inactivo)` }, ...active]
    : active;

  const change = (changes: Partial<PaymentDraft>, keepCapital = false) => {
    if (locked) return;
    write.reset();
    if (!keepCapital) setCapitalTyped(null);
    setDraft((current) => ({ ...current, ...changes }));
  };

  function changeCapital(typed: string) {
    if (locked) return;
    write.reset();
    setCapitalTyped(typed);
    const interest = interestFromCapital(draft.amount, typed);
    if (interest !== null) setDraft((current) => ({ ...current, interest }));
  }

  function save() {
    setSubmitted(true);
    if (!request || locked) return;
    if (editing) {
      const changes = paymentChanges(editing, request);
      if (Object.keys(changes).length === 0) return onClose();
      update.mutate(
        { paymentId: editing.id, changes },
        {
          onSuccess: ({ payment, loan: after }) => {
            announce(savedPaymentText(payment.amount, after, 'corregido'));
            onClose();
          },
        },
      );
      return;
    }
    record.mutate(request, {
      onSuccess: async ({ payment, loan: after }) => {
        announce(savedPaymentText(payment.amount, after));
        if (!withReceipts || photos.count === 0) return onClose();
        setCreated(payment);
        if ((await photos.send([{ loanId: loan.id, paymentId: payment.id }], photos.unsent)) === 0) onClose();
      },
    });
  }

  const failure = write.isError ? failureOf(write.error) : null;
  const title = payOff ? 'Pagar todo' : editingPrepayment ? 'Corregir abono' : editing ? 'Corregir pago' : plan ? 'Pagar cuota' : 'Registrar pago';
  const submitTitle = locked
    ? 'Guardando...'
    : editing
      ? 'Guardar cambios'
      : total !== null && total > 0
        ? `Pagar ${loanMoney.format(total)}`
        : 'Pagar';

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
      <FormSheet title="Pago registrado" locked={photos.uploading} onClose={onClose}>
        <View style={[styles.banner, { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }]}>
          <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 14 }}>
            <Text style={styles.bold}>{failedUploadText(photos.failed)}</Text> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
          </Text>
        </View>
        <ReceiptField title="Foto del recibo" hint={RECEIPT_HINT} count={photos.count} tiles={tiles} disabled canAdd={false} onAdd={() => undefined} />
        <Button title={photos.uploading ? 'Reintentando…' : 'Reintentar la foto'} loading={photos.uploading} onPress={() => void retry()} />
        <Button title="Ahora no" variant="outline" disabled={photos.uploading} onPress={onClose} />
        <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
          Si eliges «Ahora no», puedes agregarla después desde el pago.
        </Text>
      </FormSheet>
    );
  }

  return (
    <FormSheet title={title} locked={locked} onClose={onClose}>
      {payOff ? (
        <>
          <View style={[styles.summary, { backgroundColor: colors.track }]}>
            <View style={styles.line}>
              <Text style={{ color: colors.textMuted }}>Capital que debes</Text>
              <Text style={[styles.strong, { color: colors.text }]}>{loanMoney.format(loan.outstanding)}</Text>
            </View>
          </View>
          <TextField
            label="Intereses y otros cobros"
            required
            keyboardType="decimal-pad"
            placeholder="$ 0"
            editable={!locked}
            value={draft.interest}
            onChangeText={(interest) => change({ interest })}
            error={shown('interest')}
            hint="Lo que te cobre al cerrar. Si no te cobra intereses, deja $ 0."
          />
        </>
      ) : editingPrepayment && editing ? (
        <View style={[styles.summary, { backgroundColor: colors.track }]}>
          <View style={styles.line}>
            <Text style={{ color: colors.textMuted }}>Abono a capital</Text>
            <Text style={[styles.strong, { color: colors.text }]}>{loanMoney.format(editing.amount)}</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>El monto no se corrige: bórralo y anótalo otra vez.</Text>
        </View>
      ) : (
        <>
          <TextField
            label="Monto"
            required
            keyboardType="decimal-pad"
            placeholder="$ 0"
            editable={!locked}
            value={draft.amount}
            onChangeText={(amount) =>
              change(planned ? { amount, interest: typedAmount.format(proposalOf(amount)?.interest ?? 0) } : { amount })
            }
            error={shown('amount')}
            hint={`Capital que debes: ${loanMoney.format(room)}`}
          />
          {plan && proposal && proposal.covers.length > 0 && !errors.amount && (
            <View accessibilityLabel="Cubre" style={[styles.summary, { backgroundColor: colors.track }]}>
              <Text style={[styles.strong, { color: colors.text }]}>Cubre</Text>
              {shownCovers(proposal.covers).map((cover) => (
                <View key={cover.number} style={[styles.line, styles.cover, { borderTopColor: colors.border }]}>
                  <Text style={{ color: colors.text, flexShrink: 1 }}>{coverLabel(cover, today, proposal.covers.length)}</Text>
                  <Text style={[styles.strong, { color: colors.text }]}>{loanMoney.format(cover.covered)}</Text>
                </View>
              ))}
              {hiddenCoversText(proposal.covers, today) && (
                <Text style={[styles.note, { color: colors.textMuted, borderTopColor: colors.border }]}>
                  {hiddenCoversText(proposal.covers, today)}
                </Text>
              )}
              {coverFooter(proposal.covers, plan.overdue, today, paysOff) && (
                <Text style={[styles.note, { color: colors.textMuted }]}>
                  {coverFooter(proposal.covers, plan.overdue, today, paysOff)}
                </Text>
              )}
            </View>
          )}
          <View style={styles.pair}>
            <View style={styles.half}>
              <TextField
                label="Capital"
                keyboardType="decimal-pad"
                placeholder="$ 0"
                editable={!locked}
                value={capitalTyped ?? capitalText(draft)}
                onChangeText={changeCapital}
                error={null}
                hint={plan ? 'Propuesto según el plan.' : 'Lo que baja el capital.'}
              />
            </View>
            <View style={styles.half}>
              <TextField
                label="Intereses y otros cobros"
                keyboardType="decimal-pad"
                placeholder="$ 0"
                editable={!locked}
                value={draft.interest}
                onChangeText={(interest) => change({ interest })}
                error={shown('interest')}
                hint="Mora o seguro aquí. Cámbialo según el extracto."
              />
            </View>
          </View>
        </>
      )}
      <TextField
        label="Fecha"
        required
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        editable={!locked}
        value={draft.paymentDate}
        onChangeText={(paymentDate) => change({ paymentDate }, true)}
        error={shown('paymentDate')}
        hint={editing ? undefined : 'Puede ser pasada, nunca futura.'}
      />
      <SelectField
        label="Medio de pago"
        required
        placeholder="Escoge el medio de pago"
        value={filled.paymentMethodId}
        onChange={(paymentMethodId) => change({ paymentMethodId }, true)}
        disabled={locked}
        invalid={!!shown('paymentMethodId')}
        options={options}
      />
      {shown('paymentMethodId') && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>
          {shown('paymentMethodId')}
        </Text>
      )}
      <TextField
        label="Nota (opcional)"
        maxLength={500}
        editable={!locked}
        value={draft.notes}
        onChangeText={(notes) => change({ notes }, true)}
        error={null}
        hint={editing ? 'El cambio queda en la Bitácora con tu nombre.' : undefined}
      />
      {payOff && (
        <>
          <View style={styles.line}>
            <Text style={[styles.strong, { color: colors.text, fontSize: 17 }]}>Pagas en total</Text>
            <Text style={[styles.strong, { color: colors.text, fontSize: 17 }]}>{loanMoney.format(total ?? 0)}</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>El préstamo queda pagado y pasa a «Pagados».</Text>
        </>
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
      {!editing && (
        <Aside>
          Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un Retiro en tu turno.
        </Aside>
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {!editing && record.inDoubt ? (
        <InDoubt write={record} review="los pagos del préstamo" reread={() => rereadLoan(loan.id)} onDiscarded={onClose} />
      ) : (
        <>
          <Button title={submitTitle} loading={locked} onPress={save} />
          {editing && onDelete && <Button title={editingPrepayment ? 'Borrar abono' : 'Borrar pago'} variant="danger" disabled={locked} onPress={() => onDelete(editing)} />}
        </>
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 10, padding: 12 },
  bold: { fontWeight: '700' },
  summary: { borderRadius: 10, padding: 12, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cover: { paddingTop: 8, borderTopWidth: 1 },
  note: { fontSize: 13, paddingTop: 4 },
  strong: { fontSize: 15, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
});
