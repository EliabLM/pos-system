'use client';

import type { SessionUser } from '@/interfaces';
import { AssistantConnections } from '@/components/assistant-connections';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import NoticesCard from './notices-card';

const ROLES: Record<SessionUser['role'], string> = { OWNER: 'Propietario', ADMIN: 'Administrador' };

export default function ProfileScreen({ user }: { user: SessionUser }) {
  const rows: [label: string, value: string][] = [
    ['Nombre', user.name],
    ['Correo', user.email],
    ['Negocio', user.organization.name],
    ...(user.store ? [['Tienda', user.store.name] as [string, string]] : []),
    ['Rol', ROLES[user.role]],
  ];

  return (
    <div className="space-y-6 p-4 lg:p-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">Mi perfil</h1>
        <p className="text-sm text-muted-foreground">
          {user.role === 'OWNER'
            ? `Tus datos y tus avisos en ${user.organization.name}.`
            : `Tus datos en ${user.organization.name}.`}
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Información</CardTitle>
            <CardDescription>Tus datos de acceso a este negocio.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        {user.role === 'OWNER' && <NoticesCard />}
        <div className="lg:col-start-1">
          <AssistantConnections />
        </div>
      </div>
    </div>
  );
}
