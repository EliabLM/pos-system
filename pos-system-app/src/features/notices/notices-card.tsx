import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { failureOf } from '@/features/shift/failure';
import { EmailReminder } from './email-reminder';
import { EmailStopBox } from './email-stop-box';
import { useEmailConfirmation, useNoticePreferences, useSetDueNotice } from './use-notices';

const LABEL = 'Avisarme por correo de lo que debo y lo que me deben';

export function NoticesCard() {
  const colors = useColors();
  const preferences = useNoticePreferences(true);
  const confirmation = useEmailConfirmation(true);
  const save = useSetDueNotice();
  const [failed, setFailed] = useState(false);
  const [reopened, setReopened] = useState(false);

  const saved = preferences.data;
  if (!saved && !preferences.error) return null;
  if (saved && !saved.available) return null;

  const enabled = save.isPending ? Boolean(save.variables) : (saved?.dueNoticeEnabled ?? false);
  const change = (value: boolean) => {
    setFailed(false);
    save.mutate(value, { onError: () => setFailed(true) });
  };
  const showNotices = Boolean(saved?.dueNoticeEnabled && !save.isPending);
  const needsConfirmation = showNotices && Boolean(confirmation.data?.needsConfirmation);
  const stoppedBy = showNotices ? (confirmation.data?.stoppedBy ?? null) : null;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.label, { color: colors.textMuted }]}>
        Avisos
      </Text>
      <Card>
        {!saved ? (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(preferences.error as Error)}
            </Text>
            <Button title="Reintentar" variant="outline" loading={preferences.isFetching} onPress={() => void preferences.refetch()} />
          </>
        ) : (
          <>
            <View style={styles.row}>
              <View style={styles.grow}>
                <Text style={[styles.title, { color: colors.text }]}>{LABEL}</Text>
                <Text style={[styles.hint, { color: colors.textMuted }]}>
                  A las 7:00 a. m., cuando una cuota vence en 3 días, hoy o ayer, o una venta a crédito venció ayer, y cada lunes si algo sigue vencido. Apaga todo el aviso. Solo cambia el tuyo.
                </Text>
              </View>
              <Switch
                accessibilityRole="switch"
                accessibilityLabel={LABEL}
                value={enabled}
                disabled={save.isPending}
                accessibilityState={{ disabled: save.isPending }}
                onValueChange={change}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor="#ffffff"
              />
            </View>
            {failed && (
              <View style={[styles.failure, { backgroundColor: colors.destructiveWash, borderColor: colors.destructive }]}>
                <View style={styles.failureTitle}>
                  <SymbolView name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tintColor={colors.destructive} size={16} />
                  <Text accessibilityRole="alert" style={[styles.failureText, { color: colors.text, fontWeight: '700' }]}>
                    No se pudo guardar
                  </Text>
                </View>
                <Text style={[styles.failureText, { color: colors.text }]}>
                  {`Revisa tu conexión. El aviso sigue ${saved.dueNoticeEnabled ? 'encendido' : 'apagado'}.`}
                </Text>
              </View>
            )}
            {stoppedBy && confirmation.data && (
              <EmailStopBox reason={stoppedBy} email={confirmation.data.email} onReopened={() => setReopened(true)} />
            )}
            {needsConfirmation && confirmation.data && (
              <EmailReminder place="profile" email={confirmation.data.email} reopened={reopened} />
            )}
          </>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  label: { fontSize: 13, fontWeight: '600', paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  grow: { flex: 1, gap: 6 },
  title: { fontSize: 16, fontWeight: '700' },
  hint: { fontSize: 13, lineHeight: 18 },
  failure: { borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 4 },
  failureTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  failureText: { fontSize: 14 },
});
