import { unwrap } from '@pos/api-client';
import type { AssistantConnection } from '@pos/dto-types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { api } from '@/features/session/app-session';
import { isOutcomeUnknown, useIdempotentMutation } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { dateTime } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';

const ASSISTANT_CONNECTIONS = ['assistant-connections'] as const;

const day = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' });

const ACCESS: Record<AssistantConnection['access'], string> = { READ: 'Consultar', OPERATE: 'Operar' };

/** The assistants the signed-in person connected (#336). */
export const useAssistantConnections = () =>
  useQuery({
    queryKey: ASSISTANT_CONNECTIONS,
    queryFn: async () => (await unwrap(api.GET('/api/v1/assistant-connections'))).data,
    // An assistant connects from outside the app: look again every time.
    staleTime: 0,
  });

/** Asistentes conectados of the Perfil tab (#336). */
export function AssistantConnections() {
  const colors = useColors();
  const { data, error, isFetching, refetch } = useAssistantConnections();

  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Asistentes conectados
      </Text>
      {error && (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(error)}
          </Text>
          <Button title="Reintentar" variant="outline" loading={isFetching} onPress={() => void refetch()} />
        </>
      )}
      {data?.length === 0 && <Text style={{ color: colors.textMuted }}>No tienes asistentes conectados.</Text>}
      {data?.map((connection) => <Connection key={connection.id} connection={connection} />)}
      {!data && !error && <ActivityIndicator color={colors.primary} />}
    </Card>
  );
}

/** One of them, with «Desconectar» after confirming. */
function Connection({ connection }: { connection: AssistantConnection }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const disconnect = useIdempotentMutation(
    (id: string, key: string) =>
      unwrap(
        api.DELETE('/api/v1/assistant-connections/{id}', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
        }),
      ),
    // Also when it fails: it may have been disconnected from the web.
    { onSettled: () => void queryClient.invalidateQueries({ queryKey: ASSISTANT_CONNECTIONS }) },
  );
  const { name, domain } = connection.assistant;
  const muted = { color: colors.textMuted, fontSize: 13 };

  return (
    <View style={[styles.connection, { borderTopColor: colors.border }]}>
      <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
      {/* The name is whatever the assistant says; the domain identifies it. */}
      <Text style={muted}>{domain}</Text>
      <Text style={muted}>
        {ACCESS[connection.access]} · {connection.organization.name}
      </Text>
      <Text style={muted}>Conectado el {day.format(new Date(connection.connectedAt))}</Text>
      <Text style={muted}>
        {connection.lastUsedAt ? `Último uso: ${dateTime.format(new Date(connection.lastUsedAt))}` : 'Sin uso todavía'}
      </Text>
      {disconnect.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(disconnect.error)}
        </Text>
      )}
      {confirming ? (
        <>
          <Text style={{ color: colors.text }}>Dejará de tener acceso y tendrás que conectarlo de nuevo.</Text>
          <Button
            title={disconnect.isError && isOutcomeUnknown(disconnect.error) ? 'Reintentar' : 'Sí, desconectar'}
            loading={disconnect.isPending}
            onPress={() => disconnect.mutate(connection.id)}
          />
          <Button
            title="Cancelar"
            variant="outline"
            onPress={() => {
              disconnect.reset();
              setConfirming(false);
            }}
          />
        </>
      ) : (
        <Button
          title="Desconectar"
          accessibilityLabel={`Desconectar ${name}`}
          variant="outline"
          onPress={() => setConfirming(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '600' },
  connection: { borderTopWidth: 1, paddingTop: 16, gap: 6 },
  name: { fontSize: 16, fontWeight: '500' },
});
