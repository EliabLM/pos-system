import { ApiClientError } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { signOut, useMe } from '@/features/session/app-session';
import { warnBeforeLeaving } from '@/features/session/leave-warning';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { Button } from '@/ui/button';
import { Card, Screen } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { AssistantConnections, useAssistantConnections } from './assistant-connections';

const ROLES: Record<Me['role'], string> = { OWNER: 'Propietario', ADMIN: 'Administrador' };

export function ProfileScreen() {
  const colors = useColors();
  const { data: me, error, isFetching, refetch } = useMe();
  const connections = useAssistantConnections();
  const [leaving, setLeaving] = useState(false);

  const failure =
    error instanceof ApiClientError ? error.message : error && !me ? OFFLINE_MESSAGE : null;

  async function leave() {
    setLeaving(true);
    await signOut();
  }

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={isFetching}
          onRefresh={() => {
            void refetch();
            void connections.refetch();
          }}
        />
      }>
      <Card>
        {failure ? (
          <>
            <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
              {failure}
            </Text>
            <Button title="Reintentar" loading={isFetching} onPress={() => void refetch()} />
          </>
        ) : me ? (
          <>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={[styles.name, { color: colors.text }]}>
                {me.user.name}
              </Text>
              <Text style={{ color: colors.textMuted }}>{me.user.email}</Text>
            </View>
            <Row label="Organización" value={me.organization.name} />
            <Row label="Rol" value={ROLES[me.role]} />
            {me.store && <Row label="Tienda" value={me.store.name} />}
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Card>
      {me?.role === 'OWNER' && !failure && (
        <Button title="Bitácora del negocio" variant="outline" onPress={() => router.push('/audit')} />
      )}
      {me && !failure && <AssistantConnections />}
      <Button title="Cerrar sesión" variant="outline" loading={leaving} onPress={() => warnBeforeLeaving(() => void leave())} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View accessible style={[styles.row, { borderTopColor: colors.border }]}>
      <Text style={[styles.rowLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  name: { fontSize: 20, fontWeight: '600' },
  row: { borderTopWidth: 1, paddingTop: 16, gap: 4 },
  rowLabel: { fontSize: 13 },
  rowValue: { fontSize: 16, fontWeight: '500' },
  error: { fontSize: 14 },
});
