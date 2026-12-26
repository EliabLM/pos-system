import type { Purchase, PurchaseBelowCostProduct } from '@pos/dto-types';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { dayKey } from '@/features/audit/format';
import { typedDay } from '@/features/expenses/format';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { TextField } from './form-sheet';
import { FREQUENCIES, type PaymentPlanFrequency } from './payment-plan';
import { payableNow, purchaseMoney } from './purchase-payments';
import { ReceiptField, ReceiptTile } from './receipt-field';
import { RECEIPT_HINT } from './receipt-photos';
import {
  newPaymentIds,
  owingSummary,
  receiveBody,
  receiveDay,
  receiveErrors,
  receivesPayment,
  type ReceiveDraft,
  type ReceiveMode,
} from './receive-payment';
import { rereadPurchases } from './use-change-purchases';
import { useReceiptPhotos, useReceiptsEnabled } from './use-receipt-photos';
import type { useReceivePurchase } from './use-receive-purchase';

const MODES: { value: ReceiveMode; title: string; hint: string }[] = [
  { value: 'full', title: 'Pagada completa', hint: 'Pagas hoy lo que falta.' },
  { value: 'owing', title: 'Queda debiendo', hint: 'Anotas un pago inicial y un plan, si quieres.' },
];

export type Received = Purchase & { belowCost: PurchaseBelowCostProduct[] };

const receivedFailedText = (failed: number) =>
  `La compra quedó recibida y pagada, pero ${failed === 1 ? '1 foto no subió' : `${failed} fotos no subieron`}.`;

const NO_ANSWER = 'No hubo respuesta del servidor. Lo que escribiste sigue aquí. Vuelve a intentarlo: la compra no se recibirá dos veces.';

interface ReceiveSheetProps {
  purchase: Purchase;
  receive: ReturnType<typeof useReceivePurchase>;
  onReceived: (received: Received) => void;
  onSendingPhotos: (sending: boolean) => void;
  onClose: () => void;
}

export function ReceiveSheet({ purchase: current, receive, onReceived, onSendingPhotos, onClose }: ReceiveSheetProps) {
  const [purchase] = useState(current);
  const colors = useColors();
  const today = dayKey(new Date());
  const methods = usePaymentMethods();
  const options = (methods.data ?? []).map((method) => ({ value: method.id, label: method.name }));
  const fallback = (methods.data ?? []).find((method) => method.type === 'CASH')?.id ?? options[0]?.value ?? '';
  const remaining = payableNow(purchase) ?? 0;
  const covered = remaining <= 0;
  const photos = useReceiptPhotos();
  const receiptsEnabled = useReceiptsEnabled();
  const [done, setDone] = useState<Received | null>(null);

  const [mode, setMode] = useState<ReceiveMode>('full');
  const [fullMethod, setFullMethod] = useState('');
  const [initial, setInitial] = useState<{ amountText: string; methodId: string } | null>(null);
  const [planOn, setPlanOn] = useState(false);
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>('WEEKLY');
  const [installmentText, setInstallmentText] = useState('');
  const [dateText, setDateText] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const once = frequency === 'ONCE';
  const methodOf = (chosen: string) => chosen || fallback;
  const firstDate = parseDay(dateText) ?? '';
  const draft: ReceiveDraft = {
    mode,
    methodId: methodOf(fullMethod),
    initial: initial ? { amount: parseAmount(initial.amountText) ?? NaN, methodId: methodOf(initial.methodId) } : null,
    plan: planOn ? { frequency, installmentAmount: once ? null : (parseAmount(installmentText) ?? NaN), firstDate } : null,
  };
  const errors = receiveErrors(draft, remaining);
  if (planOn && !firstDate && dateText.trim()) errors.firstDate = 'Escribe la fecha como DD/MM/AAAA.';
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);
  const summary = owingSummary(draft, remaining, (value) => receiveDay(value, today));
  const locked = receive.locked || photos.uploading;
  useLeaveWarning(locked);
  const showReceipts = receiptsEnabled && !covered && receivesPayment(draft, remaining);
  const { count: photoCount, clear: clearPhotos } = photos;
  useEffect(() => {
    if (!showReceipts && photoCount > 0 && !done) clearPhotos();
  }, [showReceipts, photoCount, done, clearPhotos]);

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (locked) return;
      receive.reset();
      set(value);
    };

  function submit() {
    setSubmitted(true);
    if (locked || (!covered && Object.values(errors).some(Boolean))) return;
    const terms = receiveBody(draft, remaining);
    receive.mutate({ id: purchase.id, ...(terms ? { terms } : {}) }, { onSuccess: afterReceive });
  }

  function retry() {
    receive.retry({ onSuccess: afterReceive });
  }

  const targetsOf = (received: Received) =>
    newPaymentIds(purchase.payments, received.payments).map((paymentId) => ({ purchaseId: purchase.id, paymentId }));

  async function uploadPhotos(received: Received) {
    if ((await photos.send(targetsOf(received), photos.unsent)) === 0) onReceived(received);
  }

  async function afterReceive(received: Received) {
    if (!showReceipts || photos.count === 0) return onReceived(received);
    setDone(received);
    onSendingPhotos(true);
    await uploadPhotos(received);
  }

  const failure = receive.isError ? (receive.inDoubt ? NO_ANSWER : failureOf(receive.error)) : null;

  const tiles = photos.photos.map((photo, position) => (
    <ReceiptTile
      key={photo.id}
      id={photo.id}
      source={{ uri: photo.uri }}
      imageLabel={`Foto ${position + 1}`}
      state={photo.state}
      onRemove={locked ? undefined : { label: `Quitar foto ${position + 1}`, press: () => photos.remove(photo.id) }}
    />
  ));
  const receipts = showReceipts && (
    <ReceiptField
      count={photos.count}
      tiles={tiles}
      disabled={locked}
      onAdd={(uri) => photos.add(uri)}
      hint={mode === 'full' ? 'Va con el pago de hoy. Sin pago, no aparece.' : 'Va con el pago inicial. Sin pago, no aparece.'}
    />
  );

  if (done && !photos.uploading && photos.failed > 0) {
    return (
      <Modal animationType="slide" onRequestClose={() => undefined}>
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.page }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
              Compra recibida
            </Text>
            <Text style={{ color: colors.textMuted }}>
              {purchase.purchaseNumber} · {purchase.supplier.name}
            </Text>
            <View style={[styles.banner, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
              <Text accessibilityRole="alert" style={{ color: colors.down, fontSize: 15 }}>
                <Text style={styles.strong}>{receivedFailedText(photos.failed)}</Text> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
              </Text>
            </View>
            <ReceiptField count={photos.count} tiles={tiles} disabled canAdd={false} onAdd={() => undefined} hint={RECEIPT_HINT} />
          </ScrollView>
          <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
            <Button title="Reintentar la foto" onPress={() => void uploadPhotos(done)} />
            <Button title="Cerrar sin la foto" variant="outline" onPress={() => onReceived(done)} />
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  return (
    <Modal animationType="slide" onRequestClose={() => {
        if (!locked) onClose();
      }}>
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.page }]}>
        <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancelar"
            disabled={locked}
            hitSlop={8}
            onPress={onClose}
            style={styles.cancel}>
            <Text style={{ color: colors.primary, fontSize: 16, opacity: locked ? 0.5 : 1 }}>Cancelar</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Recibir {purchase.purchaseNumber}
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
          <View>
            <Text style={{ color: colors.textMuted }}>
              {purchase.purchaseNumber} · {purchase.supplier.name} · Total {purchaseMoney(purchase.total)}
            </Text>
            <Text style={{ color: colors.textMuted }}>
              Cada producto suma su cantidad al stock y su costo promedio se recalcula.
            </Text>
          </View>

          <View testID="receive-balance" style={[styles.balance, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View accessible accessibilityLabel={`Anticipos: ${purchaseMoney(purchase.paid)}`} style={styles.spread}>
              <Text style={{ color: colors.textMuted }}>Anticipos</Text>
              <Text style={{ color: colors.text }}>{purchaseMoney(purchase.paid)}</Text>
            </View>
            <View accessible accessibilityLabel={`Falta por pagar: ${purchaseMoney(remaining)}`} style={styles.spread}>
              <Text style={[styles.strong, { color: colors.text }]}>Falta por pagar</Text>
              <Text style={[styles.strongAmount, { color: covered ? colors.successText : colors.text }]}>
                {purchaseMoney(remaining)}
              </Text>
            </View>
          </View>

          {covered ? (
            <View style={styles.covered}>
              <Text style={{ color: colors.text }}>✓</Text>
              <Text style={[styles.grow, { color: colors.text }]}>
                Los anticipos cubren el total. Al recibirla queda <Text style={styles.strong}>pagada</Text>.
              </Text>
            </View>
          ) : (
            <>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
                ¿Cómo la pagas?
              </Text>
              <View accessibilityRole="radiogroup" accessibilityLabel="¿Cómo la pagas?" style={styles.modes}>
                {MODES.map((option) => {
                  const selected = option.value === mode;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="radio"
                      accessibilityLabel={`${option.title}. ${option.hint}`}
                      accessibilityState={{ checked: selected, disabled: locked }}
                      disabled={locked}
                      onPress={() => edit(setMode)(option.value)}
                      style={[
                        styles.mode,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}>
                      <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.textMuted }]}>
                        {selected && <View style={[styles.dot, { backgroundColor: colors.primary }]} />}
                      </View>
                      <View style={styles.grow}>
                        <Text style={[styles.strong, { color: colors.text }]}>{option.title}</Text>
                        <Text style={[styles.small, { color: colors.textMuted }]}>{option.hint}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {mode === 'full' ? (
                <View style={styles.group}>
                  <SelectField
                    label="Medio de pago"
                    required
                    placeholder="Escoge el medio de pago"
                    value={methodOf(fullMethod)}
                    onChange={edit(setFullMethod)}
                    disabled={locked}
                    invalid={!!shown('method')}
                    options={options}
                  />
                  <Text style={{ color: shown('method') ? colors.destructive : colors.textMuted, fontSize: 13 }}>
                    {shown('method') ?? `Registra un pago de ${purchaseMoney(remaining)} con fecha de hoy.`}
                  </Text>
                  {receipts}
                </View>
              ) : (
                <View style={styles.group}>
                  <View style={styles.spread}>
                    <Text style={[styles.heading, { color: colors.text }]}>
                      Pago inicial <Text style={[styles.optional, { color: colors.textMuted }]}>(opcional)</Text>
                    </Text>
                    {initial && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Quitar pago inicial"
                        disabled={locked}
                        hitSlop={8}
                        onPress={() => edit(setInitial)(null)}>
                        <Text style={{ color: colors.primary }}>Quitar</Text>
                      </Pressable>
                    )}
                  </View>
                  {initial ? (
                    <>
                      <TextField
                        label="Monto"
                        keyboardType="decimal-pad"
                        placeholder="$ 0"
                        editable={!locked}
                        value={initial.amountText}
                        onChangeText={(amountText) => edit(setInitial)({ ...initial, amountText })}
                        error={shown('initialAmount')}
                      />
                      <SelectField
                        label="Medio de pago"
                        placeholder="Escoge el medio de pago"
                        value={methodOf(initial.methodId)}
                        onChange={(methodId) => edit(setInitial)({ ...initial, methodId })}
                        disabled={locked}
                        invalid={!!shown('initialMethod')}
                        options={options}
                      />
                      {shown('initialMethod') && (
                        <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>
                          {shown('initialMethod')}
                        </Text>
                      )}
                      {receipts}
                    </>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Agregar pago inicial"
                      disabled={locked}
                      onPress={() => edit(setInitial)({ amountText: '', methodId: '' })}
                      style={[styles.add, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={{ color: colors.text, fontSize: 18 }}>+</Text>
                      <Text style={{ color: colors.text, fontSize: 15 }}>Agregar pago inicial</Text>
                    </Pressable>
                  )}

                  <View style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={styles.grow}>
                      <Text style={[styles.strong, { color: colors.text }]}>Plan de pagos</Text>
                      <Text style={[styles.small, { color: colors.textMuted }]}>
                        {planOn
                          ? 'Cubre lo que queda después del pago inicial.'
                          : 'Sin plan: suma a lo que debes, nunca sale vencida. Puedes definirlo después.'}
                      </Text>
                    </View>
                    <Switch
                      accessibilityRole="switch"
                      accessibilityLabel="Plan de pagos"
                      value={planOn}
                      disabled={locked}
                      onValueChange={edit(setPlanOn)}
                      trackColor={{ true: colors.primary, false: colors.border }}
                      thumbColor="#ffffff"
                    />
                  </View>
                  {shown('plan') && (
                    <Text accessibilityRole="alert" style={{ color: colors.destructive, fontSize: 13 }}>
                      {shown('plan')}
                    </Text>
                  )}
                  {planOn && (
                    <>
                      <View style={styles.pair}>
                        {!once && (
                          <View style={styles.grow}>
                            <TextField
                              label="Cuota"
                              required
                              keyboardType="decimal-pad"
                              placeholder="$ 0"
                              editable={!locked}
                              value={installmentText}
                              onChangeText={edit(setInstallmentText)}
                              error={shown('installmentAmount')}
                            />
                          </View>
                        )}
                        <View style={styles.grow}>
                          <TextField
                            label={once ? 'Fecha de pago' : 'Primera fecha'}
                            required
                            keyboardType="numbers-and-punctuation"
                            placeholder="DD/MM/AAAA"
                            editable={!locked}
                            value={dateText}
                            onChangeText={edit(setDateText)}
                            error={shown('firstDate')}
                            hint={dateText ? undefined : `Por ejemplo, ${typedDay(today)}`}
                          />
                        </View>
                      </View>
                      <View style={styles.group}>
                        <Text style={[styles.label, { color: colors.text }]}>Frecuencia</Text>
                        <View
                          accessibilityRole="radiogroup"
                          accessibilityLabel="Frecuencia"
                          style={[styles.segments, { backgroundColor: colors.track }]}>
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
                                <Text style={[styles.segmentText, { color: selected ? colors.text : colors.textMuted }]}>
                                  {option.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    </>
                  )}
                  {summary && (
                    <View
                      testID="receive-summary"
                      style={[styles.summary, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.strong, { color: colors.text }]}>{summary.title}</Text>
                      {summary.rows.map((row, index) => (
                        <View key={index} style={[styles.row, { borderTopColor: colors.border }]}>
                          <Text style={{ color: colors.text }}>{row.date}</Text>
                          <Text style={[styles.strong, { color: colors.text }]}>{row.amount}</Text>
                        </View>
                      ))}
                      {summary.more > 0 && <Text style={{ color: colors.textMuted }}>y {summary.more} más</Text>}
                    </View>
                  )}
                </View>
              )}
            </>
          )}
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          {receive.inDoubt ? (
            <InDoubt write={receive} review="las compras" reread={rereadPurchases} onRetry={retry} onDiscarded={onClose} />
          ) : (
            <Button title={locked ? 'Recibiendo...' : 'Recibir compra'} loading={locked} onPress={submit} />
          )}
        </View>
      </SafeAreaView>
    </Modal>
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
  balance: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 6 },
  spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  strong: { fontSize: 15, fontWeight: '700' },
  strongAmount: { fontSize: 17, fontWeight: '700' },
  small: { fontSize: 13 },
  grow: { flex: 1 },
  heading: { fontSize: 17, fontWeight: '700' },
  optional: { fontSize: 15, fontWeight: '400' },
  covered: { flexDirection: 'row', gap: 10, paddingHorizontal: 8 },
  modes: { gap: 10 },
  mode: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14, alignItems: 'flex-start' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: 10 },
  add: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: radius.control },
  planCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  pair: { flexDirection: 'row', gap: 12 },
  label: { fontSize: 14, fontWeight: '500' },
  segments: { flexDirection: 'row', borderRadius: radius.control, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  segmentText: { fontSize: 13, fontWeight: '500' },
  summary: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingVertical: 8 },
  footer: { borderTopWidth: 1, padding: 16, gap: 8 },
});
