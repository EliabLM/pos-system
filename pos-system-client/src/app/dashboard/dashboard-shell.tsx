'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { AppSidebar } from '@/components/app-sidebar';
import { SiteHeader } from '@/components/site-header';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';

import { useStore } from '@/store';
import { waitForCurrentUser } from '@/lib/api/current-user';
import { sessionPerson } from '@/lib/auth/session';
import { hasRouteAccess, getUnauthorizedRedirect } from '@/lib/rbac';
import type { Access } from '@/lib/api/access';

const DashboardShell = ({
  children,
  role,
}: Readonly<{
  children: React.ReactNode;
  role: Extract<Access, { kind: 'member' }>['role'];
}>) => {
  const setUser = useStore((state) => state.setUser);
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const canSeeRoute = hasRouteAccess(role, pathname);

  useEffect(() => {
    if (!canSeeRoute) router.replace(getUnauthorizedRedirect());
  }, [canSeeRoute, router]);

  useEffect(() => {
    const fetchUser = async () => {
      let waiting = false;
      try {
        const [result] = await Promise.all([waitForCurrentUser(undefined, { onBusy: () => setBusy(true) }), sessionPerson()]);

        if (result.status === 'busy') {
          waiting = true;
          setTimeout(() => window.location.reload(), 5000);
          return;
        }

        if (result.status !== 'ok') {
          setUser(null);
          window.location.href = '/auth/login';
          return;
        }

        setUser(result.user);
      } catch (error) {
        console.error('Error fetching user:', error);
        setUser(null);
        window.location.href = '/auth/login';
      } finally {
        if (!waiting) setIsLoading(false);
      }
    };

    fetchUser();
  }, [setUser]);

  if (isLoading || !canSeeRoute) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="flex flex-col items-center gap-2">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">
            {busy ? 'Hay muchas solicitudes, espera un momento...' : 'Cargando...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={
        {
          '--sidebar-width': 'calc(var(--spacing) * 72)',
          '--header-height': 'calc(var(--spacing) * 12)',
        } as React.CSSProperties
      }
    >
      <AppSidebar variant="inset" />
      <SidebarInset>
        <SiteHeader />
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
};

export default DashboardShell;
