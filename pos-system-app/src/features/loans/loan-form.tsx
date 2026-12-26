import type { Loan } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiClientError } from '@pos/api-client';
import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField, type SelectOption } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { LenderField } from './lender-field';
import { MissingLoan } from './loan-detail-screen';
import { changesOf, checkLoan, deductedText, draftOf, emptyDraft, type LoanDraft } from './loan-draft';
import { Choice, PlanFields } from './loan-plan-fields';
import { checkPlan, emptyPlanDraft, NO_PLAN_ERRORS, withLoanDate, withSuggestion, type PlanDraft } from './loan-plan-draft';
import { ReceiptField, ReceiptTile } from '@/features/purchases/receipt-field';
import { failedUploadText } from '@/features/purchases/receipt-photos';
import { useReceiptsEnabled } from '@/features/purchases/use-receipt-photos';
import { rereadLoans, useLoanReceiptPhotos, useLoan, useRecordLoan, useUpdateLoan } from './use-loans';

export function NewLoanScreen() {
  return (
    <OwnerOnly>
      <NewLoan />
    </OwnerOnly>
  );
}

export function EditLoanScreen() {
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

  if (loan.data) return <OpenedLoan loan={loan.data} />;
  if (loan.error instanceof ApiClientError && loan.error.status === 404) return <MissingLoan />;
  return (
    <View style={[styles.fill, styles.loading, { backgroundColor: colors.page }]}>
      {loan.error ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            No se pudo cargar el préstamo. {failureOf(loan.error)}
          </Text>
          <Button title="Reintentar" loading={loan.isFetching} onPress={() => void loan.refetch()} />
        </>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
    </View>
  );
}

function OpenedLoan({ loan }: { loan: Loan }) {
  const [opened] = useState(loan);
  const [today] = useState(() => dayKey(new Date()));
  return <EditLoan loan={opened} today={today} />;
}

function useLoanFields(loan: Loan | null, today: string) {
  const [draft, setDraft] = useState<LoanDraft>(() => (loan ? draftOf(loan, today) : emptyDraft(today)));
  const [plan, setPlan] = useState<PlanDraft>(() => emptyPlanDraft(parseDay(draft.loanDate)));
  const [submitted, setSubmitted] = useState(false);
  const { errors, request } = checkLoan(draft, today);
  const principal = parseAmount(draft.principal);
  const planCheck = checkPlan(plan, principal, parseDay(draft.loanDate));
  const none = { lender: null, principal: null, loanDate: null, disbursedOn: null, paymentMethodId: null, disbursedAmount: null };

  return {
    draft,
    plan,
    today,
    errors: submitted ? errors : none,
    planErrors: submitted ? planCheck.errors : NO_PLAN_ERRORS,
    set<Key extends keyof LoanDraft>(key: Key, value: LoanDraft[Key]) {
      setDraft((current) => ({ ...current, [key]: value }));
    },
    setPlan,
    setPrincipal(value: string) {
      setPlan((current) => withSuggestion(current, parseAmount(value)));
      setDraft((current) => ({ ...current, principal: value }));
    },
    setLoanDate(value: string) {
      setPlan((current) => withLoanDate(current, parseDay(draft.loanDate), parseDay(value)));
      setDraft((current) => ({
        ...current,
        loanDate: value,
        disbursedOn: current.disbursedOn === current.loanDate ? value : current.disbursedOn,
      }));
    },
    check() {
      setSubmitted(true);
      if (!request) return null;
      if (plan.enabled && !planCheck.request) return null;
      return planCheck.request ? { ...request, plan: planCheck.request } : request;
    },
  };
}

type Fields = ReturnType<typeof useLoanFields>;

const PAPER_HINT = 'Hasta 3 fotos del pagaré o el contrato firmado. Son privadas.';

function NewLoan() {
  const colors = useColors();
  const [today] = useState(() => dayKey(new Date()));
  const fields = useLoanFields(null, today);
  const record = useRecordLoan();
  const photos = useLoanReceiptPhotos();
  const withPaper = useReceiptsEnabled();
  const [savedId, setSavedId] = useState<string | null>(null);
  const busy = record.locked || photos.uploading;
  useLeaveWarning(busy);

  const open = (id: string) => router.replace({ pathname: '/loans/[id]', params: { id } });

  async function sendPhotos(id: string) {
    if ((await photos.send([{ loanId: id, paymentId: null }], photos.unsent)) === 0) open(id);
  }

  function save() {
    const body = fields.check();
    if (!body) return;
    record.mutate(body, {
      onSuccess: ({ id }) => {
        announce('Préstamo registrado');
        if (!withPaper || photos.count === 0) return open(id);
        setSavedId(id);
        void sendPhotos(id);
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
      onRemove={busy || savedId ? undefined : { label: `Quitar foto ${position + 1}`, press: () => photos.remove(photo.id) }}
    />
  ));
  const retrying = savedId !== null && photos.failed > 0 && !photos.uploading;

  return (
    <Form
      intro="Solo tú lo ves. No toca la caja ni el turno."
      loan={null}
      fields={fields}
      locked={busy || savedId !== null}
      failure={record.error && `No se pudo registrar el préstamo. ${failureOf(record.error)}.`}
      onEdit={() => record.reset()}
      extra={
        withPaper && (
          <View style={styles.field}>
            {retrying && (
              <Text
                accessibilityRole="alert"
                style={[styles.banner, { borderColor: colors.destructive, color: colors.destructive }]}>
                {`El préstamo quedó guardado, pero ${failedUploadText(photos.failed).replace('El pago quedó guardado, pero ', '')} Revisa tu conexión y reintenta solo la foto.`}
              </Text>
            )}
            <ReceiptField
              title="Pagaré o contrato"
              hint={PAPER_HINT}
              count={photos.count}
              tiles={tiles}
              disabled={busy || savedId !== null}
              canAdd={savedId === null}
              onAdd={(uri) => photos.add(uri)}
            />
          </View>
        )
      }>
      {record.inDoubt ? (
        <InDoubt write={record} review="los préstamos" reread={rereadLoans} onDiscarded={() => router.back()} />
      ) : retrying && savedId ? (
        <>
          <Button title="Reintentar la foto" onPress={() => void sendPhotos(savedId)} />
          <Button title="Ahora no" variant="outline" onPress={() => open(savedId)} />
        </>
      ) : (
        <Button
          title={record.isPending ? 'Guardando...' : photos.uploading ? 'Subiendo la foto...' : 'Registrar préstamo'}
          loading={record.isPending || photos.uploading}
          onPress={save}
        />
      )}
    </Form>
  );
}

function EditLoan({ loan, today }: { loan: Loan; today: string }) {
  const fields = useLoanFields(loan, today);
  const update = useUpdateLoan(loan.id);

  function save() {
    const next = fields.check();
    if (!next) return;
    const changes = changesOf(loan, next);
    if (Object.keys(changes).length === 0) return router.back();
    update.mutate(changes, {
      onSuccess: () => {
        announce('Préstamo actualizado');
        router.back();
      },
    });
  }

  return (
    <Form
      intro="Corrige lo que anotaste mal. El cambio queda en la Bitácora."
      loan={loan}
      fields={fields}
      locked={update.isPending}
      failure={update.error && `No se pudo guardar el préstamo. ${failureOf(update.error)}.`}
      onEdit={() => update.reset()}>
      <Button title={update.isPending ? 'Guardando...' : 'Guardar cambios'} loading={update.isPending} onPress={save} />
    </Form>
  );
}

function Form({
  intro,
  loan,
  fields,
  locked,
  failure,
  onEdit,
  extra,
  children,
}: {
  intro: string;
  loan: Loan | null;
  fields: Fields;
  locked: boolean;
  failure: string | null;
  onEdit: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();
  const methods = usePaymentMethods();
  const { draft, errors, today } = fields;
  const invalid = Object.values(errors).some(Boolean) || Object.values(fields.planErrors).some(Boolean);
  const principal = parseAmount(draft.principal);
  const delivered = parseAmount(draft.disbursedAmount);
  const validPrincipal = principal !== null && principal > 0;
  const showDeducted =
    draft.lessDelivered && validPrincipal && delivered !== null && delivered > 0 && delivered < principal;

  const options: SelectOption[] = (methods.data ?? []).map((method) => ({ value: method.id, label: method.name }));
  const kept = loan?.disbursement?.paymentMethod;
  const shownOptions =
    kept && draft.paymentMethodId === kept.id && !options.some((option) => option.value === kept.id)
      ? [{ value: kept.id, label: kept.name }, ...options]
      : options;

  const edit =
    <Args extends unknown[]>(set: (...args: Args) => void) =>
    (...args: Args) => {
      onEdit();
      set(...args);
    };
  const inputStyle = (error: string | null) => [
    styles.input,
    { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
  ];
  const problem = (error: string | null) =>
    error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>;
  const label = (text: string, required = false) => (
    <Text style={[styles.label, { color: colors.text }]}>
      {text}
      {required && <Text style={{ color: colors.destructive }}> *</Text>}
    </Text>
  );
  const note = (text: string) => <Text style={[styles.hint, { color: colors.textMuted }]}>{text}</Text>;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.textMuted }}>{intro}</Text>
          {failure && (
            <Text
              accessibilityRole="alert"
              style={[styles.banner, { borderColor: colors.destructive, color: colors.destructive }]}>
              {failure} Lo que escribiste sigue aquí.
            </Text>
          )}
          {invalid && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Revisa los campos marcados.
            </Text>
          )}
          {methods.error && !methods.data && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(methods.error)}
              </Text>
              <Button title="Reintentar" variant="outline" onPress={() => void methods.refetch()} />
            </>
          )}

          <LenderField
            value={draft.lender}
            onChange={edit((value: string) => fields.set('lender', value))}
            error={errors.lender}
            disabled={locked}
          />

          <View style={styles.field}>
            {label('Capital', true)}
            <TextInput
              accessibilityLabel="Capital"
              keyboardType="decimal-pad"
              placeholder="$ 0"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={draft.principal}
              onChangeText={edit(fields.setPrincipal)}
              style={inputStyle(errors.principal)}
            />
            {problem(errors.principal) ??
              note(draft.received ? 'Lo que te prestaron, sin intereses.' : 'Lo que debes hoy, sin intereses.')}
          </View>

          <View style={styles.field}>
            {label('Fecha del préstamo', true)}
            <TextInput
              accessibilityLabel="Fecha del préstamo"
              keyboardType="numbers-and-punctuation"
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={draft.loanDate}
              onChangeText={edit(fields.setLoanDate)}
              style={inputStyle(errors.loanDate)}
            />
            {problem(errors.loanDate)}
          </View>

          <View style={styles.field}>
            {label('Nota (opcional)')}
            <TextInput
              accessibilityLabel="Nota (opcional)"
              maxLength={500}
              placeholder="Por ejemplo, para comprar mercancía"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={draft.notes}
              onChangeText={edit((value: string) => fields.set('notes', value))}
              style={inputStyle(null)}
            />
          </View>

          <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel="¿Entró la plata al negocio?">
            {label('¿Entró la plata al negocio?')}
            <Choice
              checked={draft.received}
              title="Sí, entró"
              hint="Cuenta como entrada de dinero."
              disabled={locked}
              onSelect={edit(() => fields.set('received', true))}
            />
            <Choice
              checked={!draft.received}
              title="No"
              hint="Ya lo venías pagando, o el banco le pagó directo a un vendedor."
              disabled={locked}
              onSelect={edit(() => fields.set('received', false))}
            />
          </View>

          {draft.received ? (
            <>
              <View style={styles.field}>
                {label('Fecha de entrada', true)}
                <TextInput
                  accessibilityLabel="Fecha de entrada"
                  keyboardType="numbers-and-punctuation"
                  placeholder="DD/MM/AAAA"
                  placeholderTextColor={colors.textMuted}
                  editable={!locked}
                  value={draft.disbursedOn}
                  onChangeText={edit((value: string) => fields.set('disbursedOn', value))}
                  style={inputStyle(errors.disbursedOn)}
                />
                {problem(errors.disbursedOn)}
              </View>
              <View style={styles.field}>
                <SelectField
                  label="Medio de pago"
                  placeholder="Escoge el medio de pago"
                  required
                  footnote="Si el efectivo entró al cajón, anota también un Ingreso en tu turno."
                  value={draft.paymentMethodId}
                  onChange={edit((value: string) => fields.set('paymentMethodId', value))}
                  disabled={locked}
                  invalid={!!errors.paymentMethodId}
                  options={shownOptions}
                />
                {problem(errors.paymentMethodId)}
              </View>
              {draft.lessDelivered ? (
                <View style={styles.field}>
                  {label('Plata que te entregaron')}
                  <TextInput
                    accessibilityLabel="Plata que te entregaron"
                    keyboardType="decimal-pad"
                    placeholder="$ 0"
                    placeholderTextColor={colors.textMuted}
                    editable={!locked}
                    value={draft.disbursedAmount}
                    onChangeText={edit((value: string) => fields.set('disbursedAmount', value))}
                    style={inputStyle(errors.disbursedAmount)}
                  />
                  {problem(errors.disbursedAmount) ?? note('Si te descontaron algo al desembolsar.')}
                  {showDeducted && (
                    <Text style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}>
                      {deductedText(principal, delivered, parseDay(draft.loanDate) ?? today)}
                    </Text>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Me entregaron todo"
                    disabled={locked}
                    onPress={edit(() => {
                      fields.set('lessDelivered', false);
                      fields.set('disbursedAmount', '');
                    })}
                    style={styles.link}>
                    <Text style={{ color: colors.textMuted }}>Me entregaron todo</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Me entregaron menos de lo prestado"
                  disabled={locked}
                  onPress={edit(() => fields.set('lessDelivered', true))}
                  style={styles.link}>
                  <Text style={{ color: colors.primary }}>+  Me entregaron menos de lo prestado</Text>
                </Pressable>
              )}
            </>
          ) : (
            <Text style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.card, color: colors.text }]}>
              No se crea una entrada de dinero. Escribe arriba el capital que debes hoy.
            </Text>
          )}

          <View style={styles.field}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.textMuted }]}>
              Plan de cuotas
            </Text>
            {loan ? (
              note('El plan se define o se corrige desde el detalle del préstamo.')
            ) : (
              <PlanFields
                draft={fields.plan}
                onChange={edit(fields.setPlan)}
                principal={validPrincipal ? principal : null}
                loanDate={parseDay(draft.loanDate)}
                errors={fields.planErrors}
                today={today}
                disabled={locked}
                withNone
              />
            )}
          </View>
          {extra}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>{children}</View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { padding: 16, gap: 12, justifyContent: 'center' },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  heading: { fontSize: 13, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  hint: { fontSize: 13 },
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12, fontSize: 14, overflow: 'hidden' },
  link: { minHeight: 44, justifyContent: 'center' },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center', gap: 8 },
});
