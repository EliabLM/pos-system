'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { IconBuildingStore, IconCheck, IconClock, IconLoader2 } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { confirmEmail } from '@/lib/auth/email-confirmation';

export function EmailConfirmationView({ token }: { token: string | null }) {
  const result = useQuery({
    queryKey: ['email-confirmation', token],
    queryFn: () => confirmEmail(token),
    retry: 1,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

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
            {result.isPending ? (
              <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
                <IconLoader2 className="size-4 animate-spin" aria-hidden />
                Confirmando tu correo…
              </p>
            ) : result.data?.confirmed ? (
              <>
                <span className="flex size-12 items-center justify-center rounded-full bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400">
                  <IconCheck className="size-5" aria-hidden />
                </span>
                <h1 className="text-2xl font-bold tracking-tight">Tu correo quedó confirmado</h1>
                <p className="text-muted-foreground break-words">
                  Desde mañana a las 7:00 a. m. te llega a {result.data.email ?? 'tu correo'} el aviso de vencimientos,
                  cuando haya algo que atender.
                </p>
                <Button asChild className="mt-1 w-full">
                  <Link href="/dashboard">Ir a POS</Link>
                </Button>
              </>
            ) : result.isError ? (
              <>
                <h1 className="text-2xl font-bold tracking-tight">No pudimos confirmar tu correo</h1>
                <p className="text-muted-foreground">Revisa tu conexión y vuelve a intentarlo.</p>
                <Button className="mt-1 w-full" onClick={() => void result.refetch()}>
                  Intentar otra vez
                </Button>
              </>
            ) : (
              <>
                <span className="flex size-12 items-center justify-center rounded-full bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-400">
                  <IconClock className="size-5" aria-hidden />
                </span>
                <h1 className="text-2xl font-bold tracking-tight">Este enlace ya no sirve</h1>
                <p className="text-muted-foreground">
                  Los enlaces duran 7 días y solo sirve el último. Entra a POS y, en Mi perfil, sección Avisos, toca
                  «Reenviar».
                </p>
                <Button asChild className="mt-1 w-full">
                  <Link href="/dashboard">Entrar a POS</Link>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
