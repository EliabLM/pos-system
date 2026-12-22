'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ApiClientError } from '@pos/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { callCatalogApi as call } from '@/lib/api/catalog';
import { api } from '@/lib/api/client';
import { isInvitationId } from '@/lib/auth/invitation-link';
import { sessionPerson } from '@/lib/auth/session';
import { AcceptInvitation, SignOutAndRetry } from './accept-invitation';

async function fetchInvitation(id: string) {
  if (!isInvitationId(id)) return null;
  try {
    return await call(api.GET('/api/v1/invitations/{id}/preview', { params: { path: { id } } }));
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
}

export function InvitationView({ id }: { id: string }) {
  const invitation = useQuery({ queryKey: ['invitation-link', id], queryFn: () => fetchInvitation(id), retry: false });
  const session = useQuery({
    queryKey: ['invitation-session', id],
    queryFn: sessionPerson,
    enabled: !!invitation.data,
    retry: false,
  });
  const view = invitation.data;
  const sessionEmail = session.data?.email.toLowerCase() ?? null;
  const loading = invitation.isPending || (!!view && session.isPending);

  return (
    <div className="bg-muted flex min-h-svh flex-col items-center justify-center p-6 md:p-10">
      <Card className="w-full max-w-md">
        {loading ? (
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Cargando…</CardTitle>
          </CardHeader>
        ) : !view ? (
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Esta invitación ya no es válida</CardTitle>
            <CardDescription>
              Venció, fue revocada o ya se usó. Pide al propietario un enlace nuevo.
            </CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader className="text-center">
              <CardTitle className="text-xl">Te invitaron a {view.organizationName}</CardTitle>
              <CardDescription>
                Entrarás como administrador con el correo <strong>{view.email}</strong>
                {view.storeName && (
                  <>
                    {' '}para operar la tienda <strong>{view.storeName}</strong>
                  </>
                )}
                .
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {!sessionEmail && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Para aceptar, entra o crea tu cuenta con ese correo.
                  </p>
                  <Button asChild>
                    <Link href={`/auth/register?invitacion=${view.id}`}>Crear mi cuenta</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href={`/auth/login?invitacion=${view.id}`}>Ya tengo cuenta</Link>
                  </Button>
                </>
              )}
              {sessionEmail === view.email && <AcceptInvitation invitationId={view.id} />}
              {sessionEmail && sessionEmail !== view.email && (
                <>
                  <p role="alert" className="text-sm">
                    Iniciaste sesión como <strong>{sessionEmail}</strong>. Esta invitación es para{' '}
                    <strong>{view.email}</strong>.
                  </p>
                  <SignOutAndRetry invitationId={view.id} />
                </>
              )}
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
