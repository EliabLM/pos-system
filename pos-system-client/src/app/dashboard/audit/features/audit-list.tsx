'use client';

import React, { useState } from 'react';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuditLogs } from '@/hooks/useAuditLogs';
import { BUSINESS_TIME_ZONE } from '@/lib/time';
import { describeAuditEntry, EVENT_LABELS } from './describe-audit-entry';

const PAGE_SIZE = 50;

const dateTime = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Owner screen: audit trail of the organization (#27). */
const AuditList = () => {
  const [page, setPage] = useState(1);
  const logs = useAuditLogs(page, PAGE_SIZE);
  const pages = Math.max(1, Math.ceil((logs.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className='@container/main flex flex-1 flex-col gap-2'>
      <div className='flex flex-col gap-4 py-4 md:gap-6 md:py-6'>
        <div className='px-4 lg:px-6'>
          <Card className='@container/card'>
            <CardHeader>
              <CardTitle>Auditoría</CardTitle>
              <CardDescription>
                Quién hizo qué en tu organización: ingresos, invitaciones, roles,
                anulaciones, ajustes de stock, precios y descuentos.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {logs.isLoading ? (
                <div className='space-y-2'>
                  {[...Array(5)].map((_, index) => (
                    <Skeleton key={index} className='h-10 w-full' />
                  ))}
                </div>
              ) : logs.isError ? (
                <p className='py-8 text-center text-sm text-destructive'>
                  No se pudo cargar la auditoría. Recarga la página.
                </p>
              ) : !logs.data || logs.data.entries.length === 0 ? (
                <p className='py-8 text-center text-sm text-muted-foreground'>
                  Todavía no hay eventos registrados.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Usuario</TableHead>
                      <TableHead>Evento</TableHead>
                      <TableHead>Detalle</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.data.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell>{dateTime.format(new Date(entry.createdAt))}</TableCell>
                        <TableCell>
                          {entry.actorName ?? 'Usuario eliminado'}
                          {entry.assistant && (
                            <span className='block text-xs text-muted-foreground'>
                              Canal: Asistente ({entry.assistant}
                              {entry.assistantDomain && ` · ${entry.assistantDomain}`})
                            </span>
                          )}
                        </TableCell>
                        <TableCell className='font-medium'>
                          {entry.event ? EVENT_LABELS[entry.event] : '—'}
                        </TableCell>
                        <TableCell className='whitespace-normal'>
                          {describeAuditEntry(entry)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {pages > 1 && (
                <div className='mt-4 flex items-center justify-end gap-2'>
                  <span className='text-sm text-muted-foreground'>
                    Página {page} de {pages}
                  </span>
                  <Button
                    variant='outline'
                    size='icon'
                    aria-label='Página anterior'
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <IconChevronLeft className='size-4' />
                  </Button>
                  <Button
                    variant='outline'
                    size='icon'
                    aria-label='Página siguiente'
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    <IconChevronRight className='size-4' />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default AuditList;
