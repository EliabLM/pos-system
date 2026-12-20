'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { IconLoader2 } from '@tabler/icons-react';
import type { AuditEntry } from '@/actions/audit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuditLogs } from '@/hooks/useAuditLogs';
import { BUSINESS_TIME_ZONE, businessDayKey } from '@/lib/time';
import AuditDetailSheet from './audit-detail-sheet';
import AuditFiltersBar from './audit-filters-bar';
import {
  auditApiFilters,
  auditSearch,
  dayHeading,
  groupByDay,
  hasActiveAuditFilters,
  parseAuditFilters,
  whoOf,
  type AuditScreenFilters,
} from './audit-filters';

const time = new Intl.DateTimeFormat('es-CO', { timeZone: BUSINESS_TIME_ZONE, hour: 'numeric', minute: '2-digit' });

function Row({ entry, onOpen }: { entry: AuditEntry; onOpen: (id: string) => void }) {
  return (
    <li>
      <button
        type='button'
        data-testid='audit-row'
        className='grid w-full gap-x-4 gap-y-1 rounded-md px-3 py-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50 md:grid-cols-[5.5rem_minmax(0,16rem)_minmax(0,1fr)]'
        onClick={() => onOpen(entry.id)}
      >
        <span className='text-sm tabular-nums text-muted-foreground'>{time.format(new Date(entry.createdAt))}</span>
        <span className='min-w-0 break-words text-sm'>{whoOf(entry)}</span>
        <span className='min-w-0 space-y-1'>
          <span className='flex flex-wrap items-center gap-2'>
            <span className='break-words text-sm font-medium'>{entry.eventLabel}</span>
            {entry.themeLabel && <Badge variant='outline'>{entry.themeLabel}</Badge>}
          </span>
          {entry.description && (
            <span className='block break-words text-sm text-muted-foreground'>{entry.description}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function Loading() {
  return (
    <div className='space-y-3' aria-busy data-testid='audit-loading'>
      <span className='sr-only'>Cargando...</span>
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className='h-12 w-full' />
      ))}
    </div>
  );
}

const AuditScreen = () => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [opened, setOpened] = useState<string | null>(null);
  const today = businessDayKey(new Date());
  const filters = useMemo(
    () => parseAuditFilters(new URLSearchParams(searchParams.toString()), today),
    [searchParams, today],
  );
  const filtered = hasActiveAuditFilters(filters);
  const apply = useCallback(
    (next: AuditScreenFilters) => {
      const search = auditSearch(next);
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    },
    [router, pathname],
  );
  const logs = useAuditLogs(auditApiFilters(filters));
  const entries = logs.data?.pages.flatMap((page) => page.entries) ?? [];
  const groups = groupByDay(entries);

  return (
    <div className='@container/main flex flex-1 flex-col gap-2'>
      <div className='flex flex-col gap-4 py-4 md:gap-6 md:py-6'>
        <div className='px-4 lg:px-6'>
          <Card className='@container/card'>
            <CardHeader>
              <CardTitle>Bitácora</CardTitle>
              <CardDescription>
                Todo lo que pasa en tu negocio: quién hizo qué, cuándo, sobre qué y qué cambió. Toca un registro para ver
                el antes y el después.
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-4'>
              <AuditFiltersBar
                filters={filters}
                active={filtered}
                today={today}
                onChange={apply}
                onClear={() => apply({})}
              />
              {logs.isError ? (
                <div className='space-y-3 py-8 text-center'>
                  <p className='text-sm text-destructive'>No se pudo cargar la Bitácora.</p>
                  <Button variant='outline' size='sm' onClick={() => logs.refetch()}>
                    Reintentar
                  </Button>
                </div>
              ) : logs.isLoading ? (
                <Loading />
              ) : entries.length === 0 ? (
                <p className='py-8 text-center text-sm text-muted-foreground' data-testid='audit-empty'>
                  {filtered ? 'No hay registros con estos filtros.' : 'Todavía no hay registros en la Bitácora.'}
                </p>
              ) : (
                <div className='space-y-4' aria-busy={logs.isFetching && !logs.isFetchingNextPage}>
                  {groups.map((group) => (
                    <section key={group.day} className='space-y-1'>
                      <h2 className='border-b pb-1 text-sm font-semibold capitalize'>{dayHeading(group.day, today)}</h2>
                      <ul className='divide-y'>
                        {group.entries.map((entry) => (
                          <Row key={entry.id} entry={entry} onOpen={setOpened} />
                        ))}
                      </ul>
                    </section>
                  ))}
                  {logs.hasNextPage && (
                    <div className='flex justify-center'>
                      <Button variant='outline' disabled={logs.isFetchingNextPage} onClick={() => logs.fetchNextPage()}>
                        {logs.isFetchingNextPage && <IconLoader2 className='mr-2 h-4 w-4 animate-spin' />}
                        Cargar más
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <AuditDetailSheet id={opened} onClose={() => setOpened(null)} />
    </div>
  );
};

const AuditList = () => (
  <Suspense fallback={null}>
    <AuditScreen />
  </Suspense>
);

export default AuditList;
