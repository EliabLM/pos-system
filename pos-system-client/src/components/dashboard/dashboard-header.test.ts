import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { hasRouteAccess } from '@/lib/rbac';
import { useStore } from '@/store';
import type { SessionUser } from '@/interfaces';

const memory = new Map<string, string>();
Object.assign(globalThis, {
  React,
  sessionStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  },
});

function hrefsOf(role: 'OWNER' | 'ADMIN'): string[] {
  Object.assign(useStore.getInitialState(), { user: { role, organizationId: 'org' } as unknown as SessionUser });
  const client = new QueryClient();
  const html = renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(TooltipProvider, null, React.createElement(DashboardHeader, {}))
    )
  );
  client.clear();
  return [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
}

test('el administrador solo ve en el Panel enlaces a rutas que puede abrir', () => {
  const hrefs = hrefsOf('ADMIN');

  assert.ok(hrefs.includes('/dashboard/sales/new'));
  for (const href of hrefs) {
    assert.ok(hasRouteAccess('ADMIN', href.split('?')[0]), `${href} lo devolvería al Panel`);
  }
});

test('el administrador no ve Ver Reportes y el propietario sí', () => {
  assert.equal(hrefsOf('ADMIN').includes('/dashboard/reports'), false);
  assert.equal(hrefsOf('OWNER').includes('/dashboard/reports'), true);
});
