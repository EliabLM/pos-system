'use client';

import * as React from 'react';
import { IconRobot } from '@tabler/icons-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useAssistantConnections, useDisconnectAssistant } from '@/hooks/useAssistantConnections';
import { BUSINESS_TIME_ZONE } from '@/lib/time';

type Connection = NonNullable<ReturnType<typeof useAssistantConnections>['data']>[number];

const day = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: BUSINESS_TIME_ZONE });
const dayAndTime = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: BUSINESS_TIME_ZONE,
});

const ACCESS: Record<Connection['access'], string> = { READ: 'Consultar', OPERATE: 'Operar' };

/** Asistentes conectados of Mi Perfil (#336). */
export function AssistantConnections() {
  const { data, error, isPending, refetch } = useAssistantConnections();
  const headingId = React.useId();

  return (
    <section aria-labelledby={headingId} className="rounded-lg border p-4 space-y-4">
      <div className="flex items-center gap-2">
        <IconRobot className="h-5 w-5 text-muted-foreground" />
        <h4 id={headingId} className="font-semibold">
          Asistentes conectados
        </h4>
      </div>
      <Separator />
      {data ? (
        data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tienes asistentes conectados.</p>
        ) : (
          <ul className="divide-y">
            {data.map((connection) => (
              <ConnectionRow key={connection.id} connection={connection} />
            ))}
          </ul>
        )
      ) : isPending ? (
        <p className="text-sm text-muted-foreground">Cargando asistentes...</p>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-sm text-destructive">
            {error?.message}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Reintentar
          </Button>
        </div>
      )}
    </section>
  );
}

function ConnectionRow({ connection }: { connection: Connection }) {
  const disconnect = useDisconnectAssistant();
  const [confirming, setConfirming] = React.useState(false);
  const { name, domain } = connection.assistant;

  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium break-words">{name}</span>
            <Badge variant="secondary">{ACCESS[connection.access]}</Badge>
          </div>
          {/* The name is whatever the assistant says; the domain identifies it. */}
          <p className="text-xs text-muted-foreground break-all">{domain}</p>
          <p className="text-xs text-muted-foreground">
            {connection.organization.name} · Conectado el {day.format(connection.connectedAt)}
          </p>
          <p className="text-xs text-muted-foreground">
            {connection.lastUsedAt ? `Último uso: ${dayAndTime.format(connection.lastUsedAt)}` : 'Sin uso todavía'}
          </p>
        </div>
        {!confirming && (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Desconectar ${name}`}
            onClick={() => setConfirming(true)}
          >
            Desconectar
          </Button>
        )}
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto text-sm">Dejará de tener acceso y tendrás que conectarlo de nuevo.</p>
          <Button variant="outline" size="sm" disabled={disconnect.isPending} onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate(connection.id)}
          >
            {disconnect.isPending ? 'Desconectando...' : 'Sí, desconectar'}
          </Button>
        </div>
      )}
    </li>
  );
}
