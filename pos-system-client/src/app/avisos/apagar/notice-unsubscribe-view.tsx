'use client';

import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { IconAlertTriangle, IconBuildingStore, IconCheck, IconLoader2, IconMail } from '@tabler/icons-react';
import { ApiClientError } from '@pos/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { api } from '@/lib/api/client';
import { callApi } from '@/lib/api/call';

type Target = { organizationName: string } | null;

async function previewLink(token: string | null): Promise<Target> {
  if (!token) return null;
  try {
    return await callApi(api.GET('/api/v1/notice-unsubscribe', { params: { query: { token } } }));
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
}

async function turnOff(token: string | null): Promise<Target> {
  if (!token) return null;
  try {
    return await callApi(api.POST('/api/v1/notice-unsubscribe', { body: { token } }));
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
}

function Icon({ tone, children }: { tone: 'neutral' | 'success' | 'danger'; children: React.ReactNode }) {
  const tones = {
    neutral: 'bg-muted text-foreground',
    success: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400',
    danger: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400',
  } as const;
  return <span className={`flex size-12 items-center justify-center rounded-full ${tones[tone]}`}>{children}</span>;
}

export function NoticeUnsubscribeView({ token }: { token: string | null }) {
  const link = useQuery({
    queryKey: ['notice-unsubscribe', token],
    queryFn: () => previewLink(token),
    retry: 1,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const off = useMutation({ mutationFn: () => turnOff(token) });
  const done = off.data !== undefined && off.data !== null ? off.data : null;
  const invalid = (!link.isPending && !link.isError && link.data === null) || (off.isSuccess && off.data === null);

  return (
    <main className="bg-muted/40 flex min-h-svh flex-col items-center px-4 py-16 sm:py-28">
      <div className="flex w-full max-w-[30rem] flex-col gap-7">
        <div className="flex items-center gap-2 self-center text-base font-semibold">
          <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
            <IconBuildingStore className="size-4" aria-hidden />
          </span>
          POS Ágil
        </div>
        <Card className="py-0">
          <CardContent className="flex flex-col gap-4 p-6 sm:p-8">
            {invalid ? (
              <>
                <Icon tone="danger">
                  <IconAlertTriangle className="size-5" aria-hidden />
                </Icon>
                <h1 className="text-2xl font-bold tracking-tight">Este enlace no sirve</h1>
                <p className="text-muted-foreground">
                  Puede que se haya copiado incompleto. Para apagar el aviso, entra a POS y ve a Mi perfil, sección
                  Avisos.
                </p>
                <Button asChild className="mt-1 w-full">
                  <Link href="/dashboard">Entrar a POS</Link>
                </Button>
              </>
            ) : done ? (
              <>
                <Icon tone="success">
                  <IconCheck className="size-5" aria-hidden />
                </Icon>
                <h1 className="text-2xl font-bold tracking-tight">Apagaste el aviso</h1>
                <p className="text-muted-foreground break-words">
                  Ya no te llega el aviso de vencimientos de {done.organizationName}. Puedes encenderlo otra vez en Mi
                  perfil, sección Avisos.
                </p>
                <Button asChild variant="outline" className="mt-1 w-full">
                  <Link href="/dashboard/profile">Ir a Mi perfil</Link>
                </Button>
              </>
            ) : link.isPending ? (
              <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
                <IconLoader2 className="size-4 animate-spin" aria-hidden />
                Revisando tu enlace…
              </p>
            ) : link.isError || !link.data ? (
              <>
                <h1 className="text-2xl font-bold tracking-tight">No pudimos revisar tu enlace</h1>
                <p className="text-muted-foreground">Revisa tu conexión y vuelve a intentarlo.</p>
                <Button className="mt-1 w-full" onClick={() => void link.refetch()}>
                  Intentar otra vez
                </Button>
              </>
            ) : (
              <>
                <Icon tone="neutral">
                  <IconMail className="size-5" aria-hidden />
                </Icon>
                <h1 className="text-2xl font-bold tracking-tight">¿Dejar de recibir el aviso de vencimientos?</h1>
                <p className="text-muted-foreground break-words">
                  Es el aviso de lo que debes y lo que te deben en{' '}
                  <strong className="text-foreground font-semibold">{link.data.organizationName}</strong>. Se apaga todo:
                  cuentas por pagar, préstamos y ventas a crédito. Solo se apaga el tuyo; los demás propietarios lo
                  siguen recibiendo.
                </p>
                {off.isError ? (
                  <p role="alert" className="text-destructive text-sm">
                    No pudimos apagar el aviso. Revisa tu conexión e inténtalo otra vez.
                  </p>
                ) : null}
                <Button className="mt-1 w-full" disabled={off.isPending} onClick={() => off.mutate()}>
                  {off.isPending ? 'Apagando…' : 'Apagar el aviso'}
                </Button>
                <p className="text-muted-foreground text-xs">Si no quieres apagarlo, cierra esta página.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
