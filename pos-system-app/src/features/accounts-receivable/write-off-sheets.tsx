import { ApiClientError } from '@pos/api-client';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { FormSheet, TextField } from '@/features/purchases/form-sheet';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { Banner, Bold } from './abono-parts';
import { useUndoOpeningWriteOff, useUndoSaleWriteOff, useWriteOffOpening, useWriteOffSale, rereadWriteOff } from './use-write-off';
import {
  recoveredWriteOffNotice,
  undoWriteOffPrompt,
  undoWriteOffToast,
  WRITE_OFF_REASON_MAX,
  writeOffBanner,
  writeOffPrompt,
  writeOffReasonError,
  writeOffToast,
  type WriteOffKind,
  type WriteOffView,
} from './write-off';

export interface WriteOffSubject {
  kind: WriteOffKind;
  id: string;
  saleNumber: string | null;
  customerName: string;
  balance: number;
  paid: number;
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

export function WriteOffSheet({ subject, onClose }: { subject: WriteOffSubject; onClose: () => void }) {
  return subject.kind === 'SALE' ? <SaleWriteOff subject={subject} onClose={onClose} /> : <OpeningWriteOff subject={subject} onClose={onClose} />;
}

function SaleWriteOff({ subject, onClose }: { subject: WriteOffSubject; onClose: () => void }) {
  const write = useWriteOffSale(subject.id);
  return (
    <WriteOffForm
      subject={subject}
      write={write}
      send={(reason, handlers) => write.mutate({ reason }, handlers)}
      retry={(handlers) => write.retry(handlers)}
      onClose={onClose}
    />
  );
}

function OpeningWriteOff({ subject, onClose }: { subject: WriteOffSubject; onClose: () => void }) {
  const write = useWriteOffOpening(subject.id);
  return (
    <WriteOffForm
      subject={subject}
      write={write}
      send={(reason, handlers) => write.mutate({ reason }, handlers)}
      retry={(handlers) => write.retry(handlers)}
      onClose={onClose}
    />
  );
}

function WriteOffForm({
  subject,
  write,
  send,
  retry,
  onClose,
}: {
  subject: WriteOffSubject;
  write: Write;
  send: (reason: string, handlers: Handlers) => void;
  retry: (handlers: Handlers) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  useLeaveWarning(write.locked);
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const prompt = writeOffPrompt(subject);
  const title = 'Dar por perdido';
  const error = submitted || reason.length > 0 ? writeOffReasonError(reason) : null;

  const handlers: Handlers = {
    onSuccess: () => {
      announce(writeOffToast(subject));
      onClose();
    },
    onError: () => undefined,
  };
  const failure = write.isError && !write.inDoubt ? failureOf(write.error ?? new Error()) : null;

  function confirm() {
    setSubmitted(true);
    if (write.locked || writeOffReasonError(reason)) return;
    send(reason.trim(), handlers);
  }

  return (
    <FormSheet title={title} locked={write.locked} onClose={onClose}>
      {write.inDoubt && (
        <Banner tone="warning">
          <Bold>No sabemos si quedó.</Bold> Se cortó la conexión. Reintenta: si ya estaba, no se marca dos veces.
        </Banner>
      )}
      <View style={styles.pair}>
        <View style={[styles.box, { backgroundColor: colors.destructiveWash }]}>
          <Text style={[styles.caption, { color: colors.down }]}>Se pierde</Text>
          <Text style={[styles.big, { color: colors.down }]}>{prompt.loss}</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>Todo lo que falta</Text>
        </View>
        <View style={[styles.box, { backgroundColor: colors.track }]}>
          <Text style={[styles.caption, { color: colors.textMuted }]}>Ya abonó</Text>
          <Text style={[styles.big, { color: colors.text }]}>{prompt.paid}</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>Se queda como está</Text>
        </View>
      </View>
      <Text style={{ color: colors.text }}>
        <Text style={styles.bold}>{prompt.strong}</Text>
        {prompt.text}
      </Text>
      {prompt.notes.map((note) => (
        <Text key={note} style={{ color: colors.textMuted }}>
          {note}
        </Text>
      ))}
      <TextField
        label="Motivo"
        required
        multiline
        placeholder="¿Por qué no va a pagar?"
        maxLength={WRITE_OFF_REASON_MAX + 50}
        editable={!write.locked}
        value={reason}
        onChangeText={(text) => {
          if (write.locked) return;
          write.reset();
          setReason(text);
        }}
        error={error}
        hint={prompt.hint}
      />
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
          reread={rereadWriteOff}
          onRetry={() => retry(handlers)}
          onDiscarded={onClose}
        />
      ) : (
        <Button title={write.isPending ? 'Guardando...' : prompt.confirm} variant="destructive" loading={write.isPending} onPress={confirm} />
      )}
    </FormSheet>
  );
}

export function UndoWriteOffSheet({
  subject,
  dueDate,
  overdue,
  onClose,
}: {
  subject: WriteOffSubject;
  dueDate: string | null;
  overdue: boolean;
  onClose: () => void;
}) {
  return subject.kind === 'SALE' ? (
    <SaleUndo subject={subject} dueDate={dueDate} overdue={overdue} onClose={onClose} />
  ) : (
    <OpeningUndo subject={subject} dueDate={dueDate} overdue={overdue} onClose={onClose} />
  );
}

type UndoProps = { subject: WriteOffSubject; dueDate: string | null; overdue: boolean; onClose: () => void };

function SaleUndo(props: UndoProps) {
  const undo = useUndoSaleWriteOff(props.subject.id);
  return <UndoForm {...props} undo={undo} />;
}

function OpeningUndo(props: UndoProps) {
  const undo = useUndoOpeningWriteOff(props.subject.id);
  return <UndoForm {...props} undo={undo} />;
}

function UndoForm({
  subject,
  dueDate,
  overdue,
  undo,
  onClose,
}: UndoProps & { undo: { isPending: boolean; isError: boolean; error: Error | null; mutate: (variables: void, options: { onSuccess: () => void; onError: (error: Error) => void }) => void } }) {
  const colors = useColors();
  const prompt = undoWriteOffPrompt({ ...subject, dueDate, overdue });

  return (
    <FormSheet title="¿Deshacer el saldo perdido?" locked={undo.isPending} onClose={onClose}>
      <Text style={{ color: colors.text }}>
        {prompt.lead} {prompt.due && <Text style={styles.bold}>{prompt.due}</Text>}
        {prompt.tail}
      </Text>
      {undo.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(undo.error ?? new Error())}
        </Text>
      )}
      <Button
        title={undo.isPending ? 'Deshaciendo...' : 'Deshacer'}
        loading={undo.isPending}
        onPress={() =>
          undo.mutate(undefined, {
            onSuccess: () => {
              announce(undoWriteOffToast(subject));
              onClose();
            },
            onError: (error) => {
              if (error instanceof ApiClientError && error.status === 409) {
                void rereadWriteOff().then(() => {
                  announce('Ese saldo ya no estaba perdido. Actualizamos la pantalla.');
                  onClose();
                });
              }
            },
          })
        }
      />
      {!undo.isPending && <Button title="No" variant="outline" onPress={onClose} />}
    </FormSheet>
  );
}

export function WrittenOffBanner({ writeOff, onUndo }: { writeOff: WriteOffView; onUndo: (() => void) | null }) {
  const colors = useColors();
  const banner = writeOffBanner(writeOff);
  return (
    <View style={[styles.banner, { backgroundColor: colors.track, borderColor: colors.border }]}>
      <View
        accessible
        accessibilityLabel={`${banner.title}, ${banner.amount}${banner.recovery ? `, ${banner.recovery}` : ''}. ${banner.detail}`}
        style={styles.bannerText}>
        <Text style={[styles.bannerTitle, { color: colors.text }]}>{`${banner.title} · ${banner.amount}`}</Text>
        {banner.recovery && <Text style={{ color: colors.successText }}>{banner.recovery}</Text>}
        <Text style={[styles.small, { color: colors.textMuted }]}>{banner.detail}</Text>
      </View>
      {onUndo && <Button title="Deshacer" variant="outline" accessibilityLabel="Deshacer el saldo perdido" onPress={onUndo} />}
    </View>
  );
}

export function RecoveredNotice({ kind, writeOff, lastRecoveredAt }: { kind: WriteOffKind; writeOff: WriteOffView; lastRecoveredAt: string | null }) {
  const colors = useColors();
  return (
    <View style={styles.notice}>
      <SymbolView name={{ ios: 'info.circle', android: 'info', web: 'info' }} tintColor={colors.textMuted} size={16} />
      <Text style={[styles.small, styles.grow, { color: colors.text }]}>{recoveredWriteOffNotice({ kind, writeOff, lastRecoveredAt })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 12 },
  box: { flex: 1, borderRadius: radius.card, padding: 12, gap: 2 },
  caption: { fontSize: 13 },
  big: { fontSize: 22, fontWeight: '700' },
  small: { fontSize: 13 },
  bold: { fontWeight: '700' },
  banner: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 8 },
  bannerText: { gap: 8 },
  bannerTitle: { fontSize: 16, fontWeight: '700' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  grow: { flex: 1 },
});
