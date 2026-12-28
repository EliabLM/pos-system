'use client';

import { useId } from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import { EmailConfirmationNotice } from '@/components/email-confirmation-notice';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useNoticePreferences, useSetDueNotice } from '@/hooks/useNoticePreferences';

export default function NoticesCard() {
  const { data } = useNoticePreferences();
  const save = useSetDueNotice();
  const headingId = useId();
  const labelId = useId();
  const hintId = useId();

  if (!data?.available) return null;

  const shown = save.isPending ? save.variables : data.dueNoticeEnabled;

  return (
    <section aria-labelledby={headingId}>
      <Card>
        <CardHeader>
          <CardTitle id={headingId}>Avisos</CardTitle>
          <CardDescription>Correos de POS para ti en este negocio.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p id={labelId} className="font-semibold">
                Avisarme por correo de lo que debo y lo que me deben
              </p>
              <p id={hintId} className="text-sm text-muted-foreground">
                Te llega a las 7:00 a. m. cuando una cuota vence en 3 días, vence hoy o venció ayer, o cuando una venta a
                crédito venció ayer, y cada lunes si algo sigue vencido. Apaga todo el aviso. Solo cambia el tuyo, no el
                de otros propietarios.
              </p>
              <p className="text-sm text-muted-foreground">
                Se envía a <strong className="font-semibold text-foreground">{data.email}</strong>.
              </p>
            </div>
            <Switch
              checked={shown}
              disabled={save.isPending}
              aria-labelledby={labelId}
              aria-describedby={hintId}
              onCheckedChange={(next) => save.mutate(next)}
              className="mt-0.5 h-6 w-11 [&_[data-slot=switch-thumb]]:size-5"
            />
          </div>
          {shown && <EmailConfirmationNotice variant="profile" />}
          {save.isError && (
            <Alert
              variant="destructive"
              className="border-red-300 bg-red-50 dark:border-red-500/40 dark:bg-red-500/10"
            >
              <IconAlertTriangle aria-hidden="true" />
              <AlertTitle className="text-foreground">No se pudo guardar el cambio</AlertTitle>
              <AlertDescription>
                Revisa tu conexión e inténtalo otra vez. El aviso sigue {data.dueNoticeEnabled ? 'encendido' : 'apagado'}.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
