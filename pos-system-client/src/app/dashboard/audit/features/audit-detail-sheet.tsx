'use client';

import { useState } from 'react';
import Link from 'next/link';
import { IconExternalLink } from '@tabler/icons-react';
import type { AuditDetail } from '@/lib/api/audit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuditLog } from '@/hooks/useAuditLogs';
import { BUSINESS_TIME_ZONE } from '@/lib/time';
import { ProductDetailDialog } from '../../products/features/product-detail-dialog';
import { SaleDetailDialog } from '../../sales/features/sale-detail-dialog';
import { whoOf } from './audit-filters';

const dateTime = new Intl.DateTimeFormat('es-CO', {
  timeZone: BUSINESS_TIME_ZONE,
  dateStyle: 'long',
  timeStyle: 'short',
});

const LINK_LABELS = { sale: 'Ver la venta', product: 'Ver el producto', purchase: 'Ver la compra' } as const;

const Value = ({ children }: { children: string | null }) => (
  <span className='min-w-0 break-words'>{children ?? '—'}</span>
);

function Changes({ changes }: { changes: AuditDetail['changes'] }) {
  if (changes.length === 0) {
    return <p className='text-sm text-muted-foreground'>Este registro no guardó datos de lo que cambió.</p>;
  }
  const created = changes.every((change) => change.before === null);
  const removed = changes.every((change) => change.after === null);
  return (
    <div className='space-y-2'>
      <h3 className='text-sm font-medium'>
        {created ? 'Datos guardados' : removed ? 'Datos que tenía' : 'Qué cambió'}
      </h3>
      <ul className='divide-y rounded-md border' data-testid='audit-changes'>
        {changes.map((change) => (
          <li key={change.field} className='space-y-1 p-3 text-sm' data-testid='audit-change'>
            <p className='font-medium'>{change.label}</p>
            {created || removed ? (
              <p className='flex'>
                <Value>{created ? change.after : change.before}</Value>
              </p>
            ) : (
              <dl className='grid gap-x-3 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]'>
                <dt className='text-muted-foreground'>Antes</dt>
                <dd className='flex'>
                  <Value>{change.before}</Value>
                </dd>
                <dt className='text-muted-foreground'>Después</dt>
                <dd className='flex'>
                  <Value>{change.after}</Value>
                </dd>
              </dl>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AuditDetailSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, isLoading, isError } = useAuditLog(id);
  const [linked, setLinked] = useState<NonNullable<AuditDetail['link']> | null>(null);

  return (
    <>
      <Sheet open={!!id} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className='w-full gap-0 overflow-y-auto sm:max-w-md' data-testid='audit-detail'>
          <SheetHeader className='border-b'>
            <SheetTitle className='break-words pr-6'>{data?.eventLabel ?? 'Detalle del registro'}</SheetTitle>
            <SheetDescription>
              {data ? `${dateTime.format(new Date(data.createdAt))}` : 'Lo que pasó, quién lo hizo y qué cambió'}
            </SheetDescription>
          </SheetHeader>
          <div className='space-y-4 p-4'>
            {isLoading ? (
              <div className='space-y-3' aria-busy>
                <Skeleton className='h-5 w-2/3' />
                <Skeleton className='h-16 w-full' />
                <Skeleton className='h-24 w-full' />
              </div>
            ) : isError || !data ? (
              <p className='text-sm text-destructive'>No se pudo cargar el registro. Ciérralo y vuelve a abrirlo.</p>
            ) : (
              <>
                <div className='space-y-1'>
                  <p className='break-words text-sm'>
                    <span className='text-muted-foreground'>Quién: </span>
                    {whoOf(data)}
                  </p>
                  {data.themeLabel && (
                    <p className='text-sm'>
                      <span className='text-muted-foreground'>Sobre qué: </span>
                      <Badge variant='outline'>{data.themeLabel}</Badge>
                    </p>
                  )}
                  {data.description && <p className='break-words text-sm font-medium'>{data.description}</p>}
                </div>
                {data.link?.type === 'purchase' && (
                  <Button asChild variant='outline' size='sm'>
                    <Link href={`/dashboard/purchases/${data.link.id}`}>
                      <IconExternalLink className='mr-2 h-4 w-4' />
                      {data.link.kind === 'OPENING_BALANCE' ? 'Ver el saldo inicial' : LINK_LABELS.purchase}
                      <span className='ml-1 max-w-48 truncate font-normal'>{data.link.label}</span>
                    </Link>
                  </Button>
                )}
                {data.link && data.link.type !== 'purchase' && (
                  <Button type='button' variant='outline' size='sm' onClick={() => setLinked(data.link)}>
                    <IconExternalLink className='mr-2 h-4 w-4' />
                    {LINK_LABELS[data.link.type]}
                    <span className='ml-1 max-w-48 truncate font-normal'>{data.link.label}</span>
                  </Button>
                )}
                <Changes changes={data.changes} />
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      {linked?.type === 'sale' && <SaleDetailDialog open onOpenChange={() => setLinked(null)} saleId={linked.id} />}
      {linked?.type === 'product' && (
        <ProductDetailDialog open onOpenChange={() => setLinked(null)} productId={linked.id} />
      )}
    </>
  );
}
