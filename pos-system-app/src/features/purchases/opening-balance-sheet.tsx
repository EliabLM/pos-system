import type { Purchase } from '@pos/dto-types';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { typedAmount, typedDay } from '@/features/expenses/format';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Aside, TextField } from './form-sheet';
import { changedOpeningBalance, openingBalanceErrors } from './opening-balance';
import { FREQUENCIES, planErrors, planPreview, type PaymentPlanFrequency } from './payment-plan';
import { purchaseMoney } from './purchase-payments';
import { purchaseDayOf } from './status';
import { rereadPurchases } from './use-change-purchases';
import { useCreateOpeningBalance, useUpdateOpeningBalance } from './use-opening-balance';

const NO_ANSWER = 'No hubo respuesta del servidor. Lo que escribiste sigue aquí. Vuelve a intentarlo: el saldo no se anotará dos veces.';

type Target = { supplier: { id: string; name: string }; balance?: undefined } | { balance: Purchase; supplier?: undefined };

type OpeningBalanceSheetProps = Target & { onClose: () => void; onCreated?: (balance: Purchase) => void };

export function OpeningBalanceSheet(props: OpeningBalanceSheetProps) {
  return props.balance ? <EditSheet balance={props.balance} onClose={props.onClose} /> : <CreateSheet {...props} />;
}

function Shell({
  title,
  locked,
  onClose,
  failure,
  footer,
  children,
}: {
  title: string;
  locked: boolean;
  onClose: () => void;
  failure: string | null;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {
        if (!locked) onClose();
      }}>
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.page }]}>
        <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancelar" disabled={locked} hitSlop={8} onPress={onClose} style={styles.cancel}>
            <Text style={{ color: colors.primary, fontSize: 16, opacity: locked ? 0.5 : 1 }}>Cancelar</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          <View style={styles.cancel} />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {failure && (
            <View style={[styles.banner, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
              <Text accessibilityRole="alert" style={[styles.bannerText, { color: colors.down }]}>
                {failure}
              </Text>
            </View>
          )}
          {children}
        </ScrollView>
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>{footer}</View>
      </SafeAreaView>
    </Modal>
  );
}

interface FieldsProps {
  amountText: string;
  onAmount: (text: string) => void;
  dateText: string;
  onDate: (text: string) => void;
  notes: string;
  onNotes: (text: string) => void;
  errors: { amount: string | null; date: string | null };
  amountHint: string;
  locked: boolean;
}

function BalanceFields({ amountText, onAmount, dateText, onDate, notes, onNotes, errors, amountHint, locked }: FieldsProps) {
  return (
    <>
      <TextField
        label="Monto"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!locked}
        value={amountText}
        onChangeText={onAmount}
        error={errors.amount}
        hint={amountHint}
      />
      <TextField
        label="Fecha"
        required
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        editable={!locked}
        value={dateText}
        onChangeText={onDate}
        error={errors.date}
        hint="La de la factura o la deuda. No puede ser futura."
      />
      <TextField label="Nota (opcional)" maxLength={500} editable={!locked} value={notes} onChangeText={onNotes} error={null} />
    </>
  );
}

function CreateSheet({ supplier, onClose, onCreated }: { supplier: { id: string; name: string }; onClose: () => void; onCreated?: (balance: Purchase) => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const create = useCreateOpeningBalance();
  const locked = create.locked;
  useLeaveWarning(locked);

  const [amountText, setAmountText] = useState('');
  const [dateText, setDateText] = useState(typedDay(today));
  const [notes, setNotes] = useState('');
  const [planOn, setPlanOn] = useState(false);
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>('WEEKLY');
  const [installmentText, setInstallmentText] = useState('');
  const [firstDateText, setFirstDateText] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const once = frequency === 'ONCE';
  const amount = parseAmount(amountText) ?? NaN;
  const date = parseDay(dateText) ?? '';
  const firstDate = parseDay(firstDateText) ?? '';
  const errors = openingBalanceErrors({ amount, date }, today);
  if (!date && dateText.trim()) errors.date = 'Escribe la fecha como DD/MM/AAAA.';
  const balance = Number.isNaN(amount) ? 0 : amount;
  const draft = { frequency, installmentAmount: once ? null : (parseAmount(installmentText) ?? NaN), firstDate };
  const planProblems = planOn ? planErrors(draft, balance) : { installmentAmount: null, firstDate: null };
  if (planOn && !firstDate && firstDateText.trim()) planProblems.firstDate = 'Escribe la fecha como DD/MM/AAAA.';
  const preview = planOn && errors.amount === null ? planPreview(draft, balance) : [];
  const shown = (error: string | null) => (submitted ? error : null);

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (locked) return;
      create.reset();
      set(value);
    };

  const body = () => ({
    supplierId: supplier.id,
    amount,
    date,
    ...(notes.trim() ? { notes: notes.trim() } : {}),
    ...(planOn ? { plan: { frequency, firstDate, ...(once ? {} : { installmentAmount: draft.installmentAmount ?? 0 }) } } : {}),
  });

  const saved = (created: Purchase) => {
    announce(`Saldo inicial anotado: suma ${purchaseMoney(created.balance)} a lo que debes.`);
    onClose();
    onCreated?.(created);
  };

  function submit() {
    setSubmitted(true);
    if (locked || Object.values({ ...errors, ...planProblems }).some(Boolean)) return;
    create.mutate(body(), { onSuccess: saved });
  }

  const failure = create.isError ? (create.inDoubt ? NO_ANSWER : failureOf(create.error)) : null;

  return (
    <Shell
      title="Anotar saldo inicial"
      locked={locked}
      onClose={onClose}
      failure={failure}
      footer={
        create.inDoubt ? (
          <InDoubt write={create} review="los saldos iniciales" reread={rereadPurchases} onRetry={() => create.retry({ onSuccess: saved })} onDiscarded={onClose} />
        ) : (
          <Button title={create.isPending ? 'Guardando...' : 'Guardar'} loading={create.isPending} onPress={submit} />
        )
      }>
      <Text style={{ color: colors.textMuted }}>{supplier.name}</Text>
      <BalanceFields
        amountText={amountText}
        onAmount={edit(setAmountText)}
        dateText={dateText}
        onDate={edit(setDateText)}
        notes={notes}
        onNotes={edit(setNotes)}
        errors={{ amount: shown(errors.amount), date: shown(errors.date) }}
        amountHint="Lo que debías en esa fecha. No mueve el stock ni el costo."
        locked={locked}
      />
      <View style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.grow}>
          <Text style={[styles.strong, { color: colors.text }]}>Definir un plan de pagos</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>Opcional. Puedes hacerlo después.</Text>
        </View>
        <Switch
          accessibilityRole="switch"
          accessibilityLabel="Definir un plan de pagos"
          value={planOn}
          disabled={locked}
          onValueChange={edit(setPlanOn)}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor="#ffffff"
        />
      </View>
      {planOn && (
        <>
          {!once && (
            <TextField
              label="Cuota"
              required
              keyboardType="decimal-pad"
              placeholder="$ 0"
              editable={!locked}
              value={installmentText}
              onChangeText={edit(setInstallmentText)}
              error={shown(planProblems.installmentAmount)}
            />
          )}
          <TextField
            label={once ? 'Fecha de pago' : 'Primera fecha'}
            required
            keyboardType="numbers-and-punctuation"
            placeholder="DD/MM/AAAA"
            editable={!locked}
            value={firstDateText}
            onChangeText={edit(setFirstDateText)}
            error={shown(planProblems.firstDate)}
            hint={once ? undefined : 'Puede ser pasada, si el acuerdo ya empezó.'}
          />
          <View style={styles.group}>
            <Text style={[styles.label, { color: colors.text }]}>Frecuencia</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Frecuencia" style={[styles.segments, { backgroundColor: colors.track }]}>
              {FREQUENCIES.map((option) => {
                const selected = option.value === frequency;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: selected }}
                    disabled={locked}
                    onPress={() => edit(setFrequency)(option.value)}
                    style={[styles.segment, selected && { backgroundColor: colors.card }]}>
                    <Text style={[styles.segmentText, { color: selected ? colors.text : colors.textMuted }]}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {preview.length > 0 && (
            <View testID="plan-preview" style={[styles.preview, { backgroundColor: colors.track }]}>
              <Text style={[styles.strong, { color: colors.text }]}>
                {preview.length} {preview.length === 1 ? 'cuota' : 'cuotas'} · cubren {purchaseMoney(balance)}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>La última es lo que reste. Los pagos cubren las cuotas en orden.</Text>
              {preview.map((row, index) => (
                <View key={index} style={[styles.previewRow, { borderTopColor: colors.border }]}>
                  <Text style={{ color: colors.text }}>{purchaseDayOf(row.dueDate)}</Text>
                  <Text style={[styles.strong, { color: colors.text }]}>{purchaseMoney(row.amount)}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
      <Aside>
        ¿Ya le pagaste una parte? Anota el saldo por el total y después los pagos con su fecha real. O anótalo solo por lo que falta.
      </Aside>
    </Shell>
  );
}

function EditSheet({ balance, onClose }: { balance: Purchase; onClose: () => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const update = useUpdateOpeningBalance(balance.id);
  const locked = update.isPending;
  const [amountText, setAmountText] = useState(typedAmount.format(balance.total));
  const [dateText, setDateText] = useState(typedDay(balance.balanceDate ?? today));
  const [notes, setNotes] = useState(balance.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const amount = parseAmount(amountText) ?? NaN;
  const date = parseDay(dateText) ?? '';
  const errors = openingBalanceErrors({ amount, date }, today, balance.paid);
  if (!date && dateText.trim()) errors.date = 'Escribe la fecha como DD/MM/AAAA.';
  const shown = (error: string | null) => (submitted ? error : null);

  const edit = (set: (value: string) => void) => (value: string) => {
    if (locked) return;
    update.reset();
    set(value);
  };

  function submit() {
    setSubmitted(true);
    if (locked || Object.values(errors).some(Boolean)) return;
    const changes = changedOpeningBalance(balance, { amount, date, notes });
    if (Object.keys(changes).length === 0) return onClose();
    update.mutate(changes, {
      onSuccess: (saved) => {
        announce(`Saldo inicial actualizado. Saldo: ${purchaseMoney(saved.balance)}.`);
        onClose();
      },
    });
  }

  return (
    <Shell
      title="Editar saldo inicial"
      locked={locked}
      onClose={onClose}
      failure={update.isError ? failureOf(update.error) : null}
      footer={<Button title={update.isPending ? 'Guardando...' : 'Guardar'} loading={update.isPending} onPress={submit} />}>
      <Text style={{ color: colors.textMuted }}>{balance.supplier.name}</Text>
      <BalanceFields
        amountText={amountText}
        onAmount={edit(setAmountText)}
        dateText={dateText}
        onDate={edit(setDateText)}
        notes={notes}
        onNotes={edit(setNotes)}
        errors={{ amount: shown(errors.amount), date: shown(errors.date) }}
        amountHint={balance.paid > 0 ? `Ya pagado: ${purchaseMoney(balance.paid)}. No puede bajar de ahí.` : 'Lo que debías en esa fecha. No mueve el stock ni el costo.'}
        locked={locked}
      />
    </Shell>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 52, borderBottomWidth: 1 },
  cancel: { minWidth: 80, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '700' },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 432, alignSelf: 'center' },
  banner: { borderWidth: 1, borderRadius: radius.card, padding: 14 },
  bannerText: { fontSize: 15, fontWeight: '600' },
  footer: { borderTopWidth: 1, padding: 16, gap: 8 },
  planCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  grow: { flex: 1 },
  strong: { fontSize: 15, fontWeight: '700' },
  small: { fontSize: 13 },
  group: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  segments: { flexDirection: 'row', borderRadius: radius.control, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  segmentText: { fontSize: 13, fontWeight: '500' },
  preview: { borderRadius: radius.card, padding: 12, gap: 4 },
  previewRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingVertical: 8 },
});
