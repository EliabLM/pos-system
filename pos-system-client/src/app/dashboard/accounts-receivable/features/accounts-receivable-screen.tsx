'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  IconAlertTriangle,
  IconBuildingStore,
  IconCheck,
  IconFileTypeXls,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconSearch,
} from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccountsReceivable, useAccountsReceivableExcel, useWrittenOffReceivables } from '@/hooks/useAccountsReceivable'
import { useStores } from '@/hooks/useStores'
import { cn } from '@/lib/utils'
import { SEARCH_MAX_LENGTH } from '@/lib/search-limit'
import { useStore } from '@/store'
import { upcomingText } from '../../accounts-payable/features/accounts-payable'
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments'
import { accountPathOf } from './customer-account'
import { debtsCountLongText, debtsCountText } from './opening-balance'
import OpeningBalanceDialog from './opening-balance-dialog'
import { openingBalancePath } from './opening-balance'
import { UndoWriteOffDialog } from './write-off-dialogs'
import { isPastDueDay } from './write-off'
import { WrittenOffTable } from './written-off-table'
import {
  writtenOffCards,
  receivableViewOf,
  writtenOffEmpty,
  writtenOffFooter,
  writtenOffSubjectOf,
  type WrittenOffRowView,
} from './written-off-list'
import { SaleDetailDialog } from '../../sales/features/sale-detail-dialog'
import {
  customerDetail,
  customerName,
  dueText,
  errorTextOf,
  excelScopeNote,
  filterFromQuery,
  footerText,
  overdueHint,
  screenStateOf,
  storeLabel,
  totalHint,
  visibleRows,
  type ReceivableFilter,
} from './accounts-receivable'

const ALL_STORES = 'all'
const GRID = 'md:grid-cols-[minmax(0,2.2fr)_8rem_8rem_minmax(0,1fr)_minmax(0,1.2fr)]'

function SummaryCard({
  label,
  value,
  hint,
  testId,
  danger,
}: {
  label: string
  value: string
  hint: string
  testId: string
  danger?: boolean
}) {
  return (
    <Card className={cn('gap-0 py-0', danger && 'border-red-300 bg-red-50 dark:border-red-500/40 dark:bg-red-500/10')}>
      <CardContent className="space-y-1 p-4 sm:p-6">
        <p className={cn('text-sm', danger ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>{label}</p>
        <p
          data-testid={testId}
          className={cn('text-2xl font-bold tabular-nums sm:text-3xl', danger && 'text-red-600 dark:text-red-400')}
        >
          {value}
        </p>
        <p className="text-xs text-muted-foreground sm:text-sm">{hint}</p>
      </CardContent>
    </Card>
  )
}

function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando cuentas por cobrar">
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  )
}

function Failed({ error, onRetry, inline }: { error: unknown; onRetry: () => void; inline?: boolean }) {
  const { title, hint } = errorTextOf(error)
  const body = (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center" data-testid="receivable-error">
      <IconAlertTriangle className="size-7 text-red-600 dark:text-red-400" aria-hidden="true" />
      <div className="space-y-1" role="alert">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Button variant="outline" onClick={onRetry}>
        <IconRefresh className="h-4 w-4" aria-hidden="true" />
        Reintentar
      </Button>
    </div>
  )
  if (inline) return body
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-0">{body}</CardContent>
    </Card>
  )
}

function RowsLoading() {
  return (
    <div className="space-y-2 py-2" aria-busy="true" aria-label="Cargando clientes">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  )
}

function Empty() {
  return (
    <Card data-testid="receivable-empty">
      <CardContent className="flex flex-col items-center gap-4 px-4 py-10 text-center sm:py-14">
        <div className="flex size-14 items-center justify-center rounded-full bg-green-500/10 text-green-600">
          <IconCheck className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Ningún cliente te debe</h2>
          <p className="text-sm text-muted-foreground">
            Cuando vendas a crédito y quede saldo, o anotes un saldo inicial, aparece aquí.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

function WrittenOffEmpty({ text }: { text: { title: string; hint: string } }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-10 text-center" data-testid="written-off-empty">
      <h2 className="font-semibold">{text.title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{text.hint}</p>
    </div>
  )
}

function useDebounced(value: string, delay = 300): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

export default function AccountsReceivableScreen() {
  const isOwner = useStore((state) => state.user?.role) === 'OWNER'
    const [search, setSearch] = useState('')
  const searchParams = useSearchParams()
  const [storeId, setStoreId] = useState<string>(() => searchParams.get('tienda') ?? ALL_STORES)
  const [filter, setFilter] = useState<ReceivableFilter>(() => filterFromQuery(searchParams.get('filtro')))
  const [noting, setNoting] = useState(false)
  const [undoing, setUndoing] = useState<WrittenOffRowView | null>(null)
  const [openSaleId, setOpenSaleId] = useState<string | null>(null)
  const router = useRouter()
  const debouncedSearch = useDebounced(search)
  const stores = useStores(undefined, false, isOwner)
  const receivable = useAccountsReceivable({
    storeId: isOwner && storeId !== ALL_STORES ? storeId : undefined,
    search: debouncedSearch,
  })

  const lostView = filter === 'LOST'
  const lost = useWrittenOffReceivables({
    storeId: isOwner && storeId !== ALL_STORES ? storeId : undefined,
    search: debouncedSearch,
  })
  const excel = useAccountsReceivableExcel(
    isOwner && storeId !== ALL_STORES ? storeId : undefined,
    lostView ? 'receivables.written_off' : 'receivables.debts',
  )
  const storeChosen = isOwner && storeId !== ALL_STORES
  const controlsInUse = storeChosen || search !== ''
  const lostState = screenStateOf({
    isLoading: lost.isLoading,
    isPlaceholderData: lost.isPlaceholderData,
    error: lost.error,
    hasData: !!lost.data,
    owesNothing: false,
    filtered: true,
  })
  const hasWrittenOff = (lost.data?.summary.count ?? 0) > 0
  const baseState = screenStateOf({
    isLoading: receivable.isLoading,
    isPlaceholderData: receivable.isPlaceholderData,
    error: receivable.error,
    hasData: !!receivable.data,
    owesNothing: receivable.data?.summary.customers === 0,
    filtered: storeChosen,
  })
  const lostPending = lost.data === undefined && !lost.error
  const view = receivableViewOf({ base: baseState, hasWrittenOff, lostPending, lostFailed: !!lost.error && !lost.data })
  const state = view === 'lost-error' ? 'empty' : view
  const data = state === 'ready' ? receivable.data : undefined
  const sameScope = !isOwner || (receivable.data?.store?.id ?? ALL_STORES) === storeId
  const cards = state !== 'error' && sameScope ? receivable.data : undefined
  const rows = data ? visibleRows(data.customers, filter) : []
  const searching = debouncedSearch.trim() !== ''
  const showExcel = lostView
    ? lostState !== 'error' && (hasWrittenOff || (receivable.data?.summary.customers ?? 0) > 0)
    : state !== 'error' && (receivable.data?.summary.customers ?? 0) > 0
  const excelNote = showExcel
    ? excelScopeNote({
        filter,
        storeName: storeChosen
          ? (stores.data?.find((store) => store.id === storeId)?.name ?? receivable.data?.store?.name ?? 'la tienda elegida')
          : isOwner
            ? null
            : (receivable.data?.store?.name ?? null),
        ownStore: !isOwner,
      })
    : null
  const total = data ? (filter === 'OVERDUE' ? data.summary.overdueCustomers : data.summary.customers) : 0
  const lostData = lostState === 'ready' ? lost.data : undefined
  const lostRows = lostData?.rows ?? []
  const lostCards = lost.data && hasWrittenOff && lostState !== 'error' ? writtenOffCards(lost.data.summary, lost.data.store) : null
  const lostStoreMatches = !isOwner || (lost.data?.store?.id ?? ALL_STORES) === storeId
  const openWrittenOff = (row: WrittenOffRowView) =>
    row.kind === 'SALE' ? setOpenSaleId(row.id) : router.push(openingBalancePath(row.id))

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cuentas por cobrar</h1>
          <p className="text-sm text-muted-foreground">Lo que te deben tus clientes por ventas a crédito y saldos iniciales.</p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 self-start sm:max-w-sm sm:items-end sm:self-auto">
          <div className="flex flex-wrap gap-2">
            {showExcel && (
              <Button
                variant="outline"
                data-testid="receivable-excel"
                aria-describedby={excelNote ? 'receivable-excel-note' : undefined}
                disabled={excel.isDownloading}
                aria-busy={excel.isDownloading}
                onClick={() => void excel.download()}
              >
                {excel.isDownloading ? (
                  <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <IconFileTypeXls className="size-4" aria-hidden="true" />
                )}
                {excel.isDownloading ? 'Preparando Excel…' : 'Descargar Excel'}
              </Button>
            )}
            {isOwner && (
              <Button variant="outline" onClick={() => setNoting(true)}>
                <IconPlus className="size-4" aria-hidden="true" />
                Anotar saldo inicial
              </Button>
            )}
          </div>
          {excelNote && (
            <p id="receivable-excel-note" data-testid="receivable-excel-note" className="text-xs text-muted-foreground sm:text-right">
              {excelNote}
            </p>
          )}
        </div>
      </div>
      {isOwner && <OpeningBalanceDialog open={noting} onOpenChange={setNoting} />}
      {undoing && (
        <UndoWriteOffDialog
          subject={writtenOffSubjectOf(undoing)}
          dueDate={undoing.dueDate}
          overdue={isPastDueDay(undoing.dueDate)}
          writeOff={{
            reason: undoing.reason,
            markedAt: undoing.markedAt,
            markedBy: undoing.markedBy,
            lost: undoing.lost,
            recovered: undoing.recovered,
            stillLost: undoing.stillLost,
          }}
          open
          onOpenChange={(open) => !open && setUndoing(null)}
        />
      )}
      {openSaleId && (
        <SaleDetailDialog
          open
          onOpenChange={(open) => {
            if (!open) setOpenSaleId(null)
          }}
          saleId={openSaleId}
        />
      )}

      {state === 'loading' && !controlsInUse ? (
        <Loading />
      ) : state === 'error' && !controlsInUse ? (
        <Failed error={receivable.error} onRetry={() => void receivable.refetch()} />
      ) : view === 'lost-error' ? (
        <Failed error={lost.error} onRetry={() => void lost.refetch()} />
      ) : state === 'empty' ? (
        <Empty />
      ) : (
        <>
          {lostView && lostCards && lostStoreMatches ? (
            <div className="grid gap-4 md:grid-cols-3">
              {lostCards.map((card) => (
                <SummaryCard key={card.testId} testId={card.testId} label={card.label} value={card.value} hint={card.hint} />
              ))}
            </div>
          ) : cards ? (
            <div className="grid gap-4 md:grid-cols-3">
              <SummaryCard
                testId="receivable-total"
                label="Total por cobrar"
                value={formatPurchaseMoney(cards.summary.total)}
                hint={totalHint(cards.summary, cards.store)}
              />
              <SummaryCard
                testId="receivable-overdue"
                label="Vencido"
                value={formatPurchaseMoney(cards.summary.overdue)}
                hint={overdueHint(cards.summary)}
                danger={cards.summary.overdue > 0}
              />
              <SummaryCard
                testId="receivable-upcoming"
                label="Próximos 7 días"
                value={formatPurchaseMoney(cards.summary.upcoming.amount)}
                hint={upcomingText(cards.summary.upcoming)}
              />
            </div>
          ) : state === 'loading' ? (
            <div className="grid gap-4 md:grid-cols-3" aria-busy="true" aria-label="Cargando las cifras">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : null}

          {!isOwner && cards?.store && (
            <p
              data-testid="receivable-store-notice"
              className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm"
            >
              <IconBuildingStore className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Ves solo lo que deben en <strong>{cards.store.name}</strong>. Si un cliente también debe en otra tienda,
                aquí ves solo tu parte.
              </span>
            </p>
          )}

          <Card className="gap-0 py-0">
            <CardContent className="space-y-4 p-4 sm:p-6">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <div className="relative sm:w-96">
                    <IconSearch
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Buscar por nombre, documento o teléfono"
                      aria-label="Buscar cliente"
                      className="pl-9"
                      maxLength={SEARCH_MAX_LENGTH}
                    />
                  </div>
                  {isOwner && (
                    <Select value={storeId} onValueChange={setStoreId}>
                      <SelectTrigger className="sm:w-56" aria-label="Tienda">
                        <span className="flex min-w-0 items-center gap-2">
                          <IconBuildingStore className="size-4 shrink-0" aria-hidden="true" />
                          <SelectValue placeholder="Todas las tiendas" />
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL_STORES}>Todas las tiendas</SelectItem>
                        {(stores.data ?? []).map((store) => (
                          <SelectItem key={store.id} value={store.id}>
                            {storeLabel(store)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="flex gap-2" role="group" aria-label="Qué clientes ver">
                  {(
                    [
                      ['ALL', 'Todos'],
                      ['OVERDUE', 'Vencidos'],
                      ['LOST', 'Perdidos'],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={filter === value ? 'default' : 'outline'}
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              {lostView ? (
                lostState === 'error' ? (
                  <Failed inline error={lost.error} onRetry={() => void lost.refetch()} />
                ) : !lostData ? (
                  <RowsLoading />
                ) : lostRows.length === 0 ? (
                  <WrittenOffEmpty
                    text={writtenOffEmpty({
                      owner: isOwner,
                      store: lostData.store,
                      searching: searching ? debouncedSearch.trim() : null,
                    })}
                  />
                ) : (
                  <>
                    <div aria-busy={lost.isFetching}>
                      <WrittenOffTable rows={lostRows} onUndo={isOwner ? setUndoing : undefined} onOpen={openWrittenOff} />
                    </div>
                    <div className="flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                      <span data-testid="written-off-count">{writtenOffFooter(lostRows.length, lostData.summary.count).count}</span>
                      <span>{writtenOffFooter(lostRows.length, lostData.summary.count).note}</span>
                    </div>
                  </>
                )
              ) : state === 'error' ? (
                <Failed inline error={receivable.error} onRetry={() => void receivable.refetch()} />
              ) : !data ? (
                <RowsLoading />
              ) : (
                <>
                  <div className="text-sm" aria-busy={receivable.isFetching}>
                    <div className={cn('hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid', GRID)}>
                      <span>Cliente</span>
                      <span className="text-right">Saldo</span>
                      <span>Vencido</span>
                      <span>Ventas</span>
                      <span>Vence la más vieja</span>
                    </div>
                    {rows.length === 0 ? (
                      <p className="px-3 py-8 text-center text-muted-foreground" data-testid="receivable-no-rows">
                        {searching
                          ? `Ningún cliente coincide con «${debouncedSearch.trim()}».`
                          : filter === 'OVERDUE'
                            ? 'Nadie tiene algo vencido.'
                            : data.store
                              ? `Nadie te debe en ${data.store.name}.`
                              : 'Nadie te debe.'}
                      </p>
                    ) : (
                      rows.map((row) => (
                        <Link
                          key={row.customer?.id ?? 'sin-cliente'}
                          href={accountPathOf(row.customer)}
                          data-testid="receivable-customer"
                          className={cn(
                            'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3 hover:bg-muted/50',
                            GRID,
                          )}
                        >
                          <div className="min-w-0">
                            <p
                              className={cn(
                                'flex flex-wrap items-center gap-2 font-medium',
                                !row.customer && 'text-muted-foreground',
                              )}
                            >
                              <span className="truncate">{customerName(row)}</span>
                              {row.customer && !row.customer.isActive && <Badge variant="secondary">Desactivado</Badge>}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{customerDetail(row.customer)}</p>
                          </div>
                          <p className="text-right font-bold tabular-nums">{formatPurchaseMoney(row.balance)}</p>
                          <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 md:col-span-1 md:contents">
                            <span>
                              {row.overdue > 0 ? (
                                <Badge
                                  variant="outline"
                                  className="border-transparent bg-red-500/10 text-red-600 tabular-nums dark:text-red-400"
                                >
                                  {formatPurchaseMoney(row.overdue)}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </span>
                            <span className="text-muted-foreground md:text-foreground">
                              <span className="md:hidden">{debtsCountLongText(row)}</span>
                              <span className="hidden md:inline">{debtsCountText(row)}</span>
                            </span>
                            <span
                              className={cn(
                                row.overdue > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
                              )}
                            >
                              {dueText(row)}
                            </span>
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                  <div className="flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                    <span data-testid="receivable-count">
                      {footerText({ shown: rows.length, total, store: isOwner ? data.store : null })}
                    </span>
                    <span>Primero lo vencido, de lo más viejo a lo más nuevo.</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
