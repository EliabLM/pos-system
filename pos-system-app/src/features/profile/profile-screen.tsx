import { ApiClientError } from '@pos/api-client';
import type { Me } from '@pos/dto-types';
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/features/expenses/notice';
import { NoticesCard } from '@/features/notices/notices-card';
import { refreshNotices } from '@/features/notices/use-notices';
import { useMe } from '@/features/session/app-session';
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

  const failure =
    error instanceof ApiClientError ? error.message : error && !me ? OFFLINE_MESSAGE : null;

  return (
    <View style={styles.fill}>
      <Screen
        refreshControl={
          <RefreshControl
            refreshing={isFetching}
            onRefresh={() => {
              void refetch();
              void connections.refetch();
              refreshNotices();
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
        {me && !failure && me.role === 'OWNER' && <NoticesCard />}
        {me && !failure && <AssistantConnections />}
      </Screen>
    <Notice />
    </View>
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
  fill: { flex: 1 },
  heading: { gap: 4 },
  name: { fontSize: 20, fontWeight: '600' },
  row: { borderTopWidth: 1, paddingTop: 16, gap: 4 },
  rowLabel: { fontSize: 13 },
  rowValue: { fontSize: 16, fontWeight: '500' },
  error: { fontSize: 14 },
});
