'use client'

import Link from 'next/link'
import { IconArrowBackUp } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments'
import { accountPathOf } from './customer-account'
import { WITHOUT_CUSTOMER } from './accounts-receivable'
import { markedDay, writtenOffDebtLabel, type WrittenOffRowView } from './written-off-list'

const GRID = 'md:grid-cols-[minmax(0,1.6fr)_7rem_minmax(0,2fr)_7rem_7rem_7.5rem]'
const GRID_NO_ACTION = 'md:grid-cols-[minmax(0,1.6fr)_7rem_minmax(0,2fr)_7rem_7rem]'

export function WrittenOffTable({
  rows,
  onUndo,
  onOpen,
  linkCustomers = true,
  testId = 'written-off-row',
}: {
  rows: WrittenOffRowView[]
  onUndo?: ((row: WrittenOffRowView) => void) | undefined
  onOpen?: ((row: WrittenOffRowView) => void) | undefined
  linkCustomers?: boolean
  testId?: string
}) {
  const grid = onUndo ? GRID : GRID_NO_ACTION
  return (
    <div className="text-sm">
      <div className={cn('hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid', grid)}>
        <span>Cliente</span>
        <span>Desde</span>
        <span>Motivo</span>
        <span className="text-right">Perdido</span>
        <span className="text-right">Recuperado</span>
        {onUndo && <span />}
      </div>
      {rows.map((row) => {
        const name = row.customer?.name ?? WITHOUT_CUSTOMER
        return (
          <div
            key={`${row.kind}-${row.id}`}
            data-testid={testId}
            className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3', grid)}
          >
            <div className="min-w-0">
              {linkCustomers ? (
                <Link
                  href={accountPathOf(row.customer)}
                  className={cn('block truncate font-medium hover:underline', !row.customer && 'text-muted-foreground')}
                >
                  {name}
                </Link>
              ) : (
                <p className="truncate font-medium">{name}</p>
              )}
              {onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(row)}
                  className="block max-w-full truncate text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
                >
                  {writtenOffDebtLabel(row)}
                </button>
              ) : (
                <p className="truncate text-xs text-muted-foreground">{writtenOffDebtLabel(row)}</p>
              )}
            </div>
            <p className="text-right font-bold tabular-nums md:order-4">{formatPurchaseMoney(row.lost)}</p>
            <p className="text-muted-foreground md:order-2 md:text-foreground">
              <span className="md:hidden">Desde el </span>
              {markedDay(row.markedAt, true)}
            </p>
            <p className="col-span-2 break-words md:order-3 md:col-span-1">{row.reason}</p>
            <p
              className={cn(
                'col-span-2 text-muted-foreground tabular-nums md:order-5 md:col-span-1 md:text-right',
                row.recovered > 0 && 'text-green-600 dark:text-green-400',
              )}
            >
              <span className="md:hidden">Recuperado: </span>
              {row.recovered > 0 ? formatPurchaseMoney(row.recovered) : '—'}
            </p>
            {onUndo && (
              <div className="col-span-2 md:order-6 md:col-span-1 md:flex md:justify-end">
                <Button variant="outline" size="sm" className="w-full md:w-auto" onClick={() => onUndo(row)}>
                  <IconArrowBackUp className="size-4" aria-hidden="true" />
                  Deshacer
                </Button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
