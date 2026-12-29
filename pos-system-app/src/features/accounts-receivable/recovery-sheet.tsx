import type { CustomerOpeningBalancePaymentRequest } from '@pos/dto-types';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { FormSheet, TextField } from '@/features/purchases/form-sheet';
import { purchaseMoney } from '@/features/purchases/purchase-payments';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { Banner, Bold, CheckingShiftSheet, NoShiftSheet, ShiftNote } from './abono-parts';
import { abonoSubmitLabel } from './split-abono';
import { rereadAbonos, useAddOpeningPayment } from './use-accounts-receivable';
import { lostWhenSent, recoveryNotice, recoveryOverMax, recoveryToast, type WriteOffKind, type WriteOffView } from './write-off';
import { useAddAbono, rereadAfterAbono } from '@/features/sales/use-abono';

export interface RecoverySubject {
  kind: WriteOffKind;
  id: string;
  title: string;
  writeOff: WriteOffView;
}

interface Handlers {
  onSuccess: () => void;
  onError: (error: Error) => void;
}

interface Write {
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  inDoubt: boolean;
  locked: boolean;
  reset: () => void;
  forget: () => void;
}

const cents = (amount: number) => Math.round(amount * 100);

export function RecoverySheet({ subject, onClose }: { subject: RecoverySubject; onClose: () => void }) {
  return subject.kind === 'SALE' ? <SaleRecovery subject={subject} onClose={onClose} /> : <OpeningRecovery subject={subject} onClose={onClose} />;
}

function SaleRecovery({ subject, onClose }: { subject: RecoverySubject; onClose: () => void }) {
  const write = useAddAbono(subject.id);
  return (
    <RecoveryForm
      subject={subject}
      write={write}
      send={(body, handlers) => write.mutate(body, handlers)}
      retry={(handlers) => write.retry(handlers)}
      reread={() => rereadAfterAbono(subject.id)}
      onClose={onClose}
    />
  );
}

function OpeningRecovery({ subject, onClose }: { subject: RecoverySubject; onClose: () => void }) {
  const write = useAddOpeningPayment(subject.id);
  return (
    <RecoveryForm
      subject={subject}
      write={write}
      send={(body, handlers) => write.mutate(body, handlers)}
      retry={(handlers) => write.retry(handlers)}
      reread={rereadAbonos}
      onClose={onClose}
    />
  );
}

function RecoveryForm({
  subject,
  write,
  send,
  retry,
  reread,
  onClose,
}: {
  subject: RecoverySubject;
  write: Write;
  send: (body: CustomerOpeningBalancePaymentRequest, handlers: Handlers) => void;
  retry: (handlers: Handlers) => void;
  reread: () => Promise<unknown>;
  onClose: () => void;
}) {
  const colors = useColors();
  const title = `Abono de ${subject.title}`;
  const shift = useCurrentShift();
  const methods = usePaymentMethods();
  useLeaveWarning(write.locked);
  const [amountText, setAmountText] = useState('');
  const [methodId, setMethodId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [noShift, setNoShift] = useState(false);
  const lostAtAttempt = useRef<number | null>(null);
  const sentAmount = useRef<number>(0);

  const max = subject.writeOff.stillLost;
  const notice = recoveryNotice(subject.writeOff);
  const amount = parseAmount(amountText) ?? Number.NaN;
  const positive = Number.isFinite(amount) && amount > 0;
  const capped = positive && cents(amount) > cents(max);
  const options = (methods.data ?? []).filter((method) => method.type !== 'CREDIT').map((method) => ({ value: method.id, label: method.name }));
  const selected = methodId ?? methods.data?.find((method) => method.type === 'CASH')?.id ?? options[0]?.value ?? '';
  const emptyError = submitted && Number.isNaN(amount) ? 'Escribe el monto que entregó.' : null;
  const zeroError = positive || Number.isNaN(amount) ? null : 'Escribe un monto mayor que cero.';
  const amountError = write.inDoubt ? null : (emptyError ?? (capped ? recoveryOverMax(max) : zeroError));

  if (!write.inDoubt) {
    if (shift.data === undefined) {
      return <CheckingShiftSheet title={title} error={shift.error} loading={shift.isFetching} onRetry={() => void shift.refetch()} onClose={onClose} />;
    }
    if (noShift || !shift.data || shift.data.status !== 'OPEN') return <NoShiftSheet title={title} onClose={onClose} />;
  }

  const handlers: Handlers = {
    onSuccess: () => {
      announce(recoveryToast({ kind: subject.kind, amount: sentAmount.current, stillLost: lostWhenSent(lostAtAttempt.current, max) }));
      lostAtAttempt.current = null;
      onClose();
    },
    onError: (error) => {
      if (/turno/i.test(error.message) && 'status' in error && error.status === 409) {
        write.forget();
        setNoShift(true);
        return;
      }
      if ('status' in error && error.status === 422) void reread();
    },
  };

  function save() {
    setSubmitted(true);
    if (write.locked || !positive || capped || selected === '') return;
    lostAtAttempt.current = max;
    sentAmount.current = amount;
    send({ paymentMethodId: selected, amount }, handlers);
  }

  const failure = write.isError && !write.inDoubt && !noShift ? failureOf(write.error ?? new Error()) : null;

  return (
    <FormSheet title={title} locked={write.locked} onClose={onClose}>
      {write.inDoubt && (
        <Banner tone="warning">
          <Bold>No sabemos si el abono quedó.</Bold> Se cortó la conexión. Guardamos el intento: al reintentar, si ya había quedado, no se
          cobra dos veces.
        </Banner>
      )}
      <View style={[styles.info, { backgroundColor: colors.track }]}>
        <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.text} size={16} />
        <Text style={[styles.infoText, { color: colors.text }]}>
          {notice.lead} <Text style={styles.bold}>{notice.strong}</Text>
          {notice.tail}
        </Text>
      </View>
      <TextField
        label="Monto que entregó"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!write.locked}
        value={amountText}
        onChangeText={(text) => {
          if (write.locked) return;
          write.reset();
          setAmountText(text);
        }}
        error={amountError}
        hint={`Hasta ${purchaseMoney(max)}`}
      />
      <SelectField
        label="Medio de pago"
        required
        placeholder="Escoge el medio de pago"
        value={selected}
        onChange={(value: string) => {
          if (write.locked) return;
          write.reset();
          setMethodId(value);
        }}
        disabled={write.locked}
        invalid={submitted && selected === ''}
        options={options}
      />
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>Crédito no aplica para abonos.</Text>
      {shift.data && <ShiftNote shift={shift.data} />}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failure}
        </Text>
      )}
      {write.inDoubt ? (
        <InDoubt
          write={{ isPending: write.isPending, retry: () => retry(handlers), forget: write.forget }}
          explained
          review="la venta y las cuentas por cobrar"
          reread={reread}
          onRetry={() => retry(handlers)}
          onDiscarded={onClose}
        />
      ) : (
        <Button
          title={write.isPending ? 'Guardando...' : abonoSubmitLabel(amountError || !positive ? Number.NaN : amount, false)}
          loading={write.isPending}
          disabled={capped}
          onPress={save}
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  info: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: radius.control, padding: 12 },
  infoText: { flex: 1, fontSize: 14 },
  bold: { fontWeight: '700' },
});
