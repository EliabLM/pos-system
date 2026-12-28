'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconBrandWhatsapp,
  IconBuildingStore,
  IconCheck,
  IconDots,
  IconEye,
  IconInfoCircle,
  IconRefresh,
} from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useCollectionMessage, useCustomerAccount, type CustomerAccountView, WITHOUT_CUSTOMER_TARGET } from '@/hooks/useAccountsReceivable'
import { useStore } from '@/store'
import { cn } from '@/lib/utils'
import { CollectionDialog } from './collection-dialog'
import { collectionErrorText, collectionTargetOf, editCustomerPath, noPhoneText } from './collection'
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments'
import { SaleDetailDialog } from '../../sales/features/sale-detail-dialog'
import SplitAbonoDialog from './split-abono-dialog'
import {
  accountErrorTextOf,
  accountSubtitle,
  accountTitle,
  debtDueText,
  debtStateOf,
  debtSubtitle,
  noDebtsText,
  paymentDay,
  paymentDebtLabel,
  salesInStoresText,
  summaryBadges,
} from './customer-account'
import { openingBalancePath } from './opening-balance'
import { isPastDueDay } from './write-off'
import { UndoWriteOffDialog, WriteOffDialog, type WriteOffSubject } from './write-off-dialogs'
import { WrittenOffTable } from './written-off-table'
import { writtenOffSubjectOf, type WrittenOffRowView } from './written-off-list'

type Account = CustomerAccountView

const DEBT_GRID = 'md:grid-cols-[minmax(0,2fr)_8rem_7rem_7rem_7rem_7rem_2.5rem]'
const PAYMENT_GRID = 'md:grid-cols-[8rem_minmax(0,1.2fr)_11rem_minmax(0,1fr)_8rem]'

function Back() {
  return (
    <Link
      href="/dashboard/accounts-receivable"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <IconArrowLeft className="size-4" aria-hidden="true" />
      Cuentas por cobrar
    </Link>
  )
}

function Notice({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <p data-testid={testId} className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm">
      {children}
    </p>
  )
}

function Debts({
  account,
  onOpen,
  onWriteOff,
}: {
  account: Account
  onOpen: (saleId: string) => void
  onWriteOff: ((subject: WriteOffSubject) => void) | null
}) {
  const router = useRouter()
  const withoutCustomer = account.customer === null
  const grid = withoutCustomer ? 'md:grid-cols-[minmax(0,2fr)_8rem_7rem_7rem_7rem_7rem_6rem_2.5rem]' : DEBT_GRID
  const customerName = accountTitle(account.customer)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lo que debe</CardTitle>
        <CardDescription>Ventas a crédito y saldos iniciales con saldo, primero lo que vence antes.</CardDescription>
      </CardHeader>
      <CardContent>
        {account.debts.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center" data-testid="account-no-debts">
            <div className="flex size-12 items-center justify-center rounded-full bg-green-500/10 text-green-600">
              <IconCheck className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm text-muted-foreground">{noDebtsText(account.customer, account.store)}</p>
          </div>
        ) : (
          <div className="text-sm">
            <div className={cn('hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid', grid)}>
              <span>{withoutCustomer ? 'Venta' : 'Venta o saldo inicial'}</span>
              <span>Vence</span>
              <span className="text-right">Total</span>
              <span className="text-right">Abonado</span>
              <span className="text-right">Falta</span>
              <span>Estado</span>
              {withoutCustomer && <span />}
              <span className="sr-only">Acciones</span>
            </div>
            {account.debts.map((debt) => {
              const state = debtStateOf(debt.state)
              const saleId = debt.saleId
              const openingBalanceId = debt.openingBalanceId
              const heading = (
                <>
                  <p className="font-medium">{saleId ? debt.saleNumber : 'Saldo inicial'}</p>
                  <p className="break-words text-xs text-muted-foreground">{debtSubtitle(debt)}</p>
                </>
              )
              return (
                <div
                  key={saleId ?? openingBalanceId ?? ''}
                  data-testid="account-debt"
                  className={cn(
                    'grid grid-cols-2 items-center gap-x-4 gap-y-1 border-b px-3 py-3 hover:bg-muted/50',
                    grid,
                  )}
                >
                  {saleId ? (
                    <button
                      type="button"
                      onClick={() => onOpen(saleId)}
                      aria-label={`Abrir la venta ${debt.saleNumber}`}
                      className="col-span-2 min-w-0 text-left md:col-span-1"
                    >
                      {heading}
                    </button>
                  ) : (
                    <Link
                      href={openingBalancePath(openingBalanceId ?? '')}
                      aria-label="Abrir el saldo inicial"
                      data-testid="account-opening-balance"
                      className="col-span-2 min-w-0 text-left md:col-span-1"
                    >
                      {heading}
                    </Link>
                  )}
                  <p className={cn(debt.state === 'OVERDUE' && 'font-semibold text-red-600 dark:text-red-400')}>
                    <span className="mr-1 text-muted-foreground md:hidden">Vence</span>
                    {debtDueText(debt)}
                  </p>
                  <p className="text-right tabular-nums">
                    <span className="mr-1 text-muted-foreground md:hidden">Total</span>
                    {formatPurchaseMoney(debt.total)}
                  </p>
                  <p className="text-muted-foreground tabular-nums md:text-right md:text-foreground">
                    <span className="mr-1 md:hidden">Abonado</span>
                    {formatPurchaseMoney(debt.paid)}
                  </p>
                  <p className="text-right font-bold tabular-nums" data-testid="account-debt-balance">
                    <span className="mr-1 text-sm font-normal text-muted-foreground md:hidden">Falta</span>
                    {formatPurchaseMoney(debt.balance)}
                  </p>
                  <div>
                    <Badge variant="outline" className={state.className}>
                      {state.label}
                    </Badge>
                  </div>
                  {withoutCustomer && saleId && (
                    <div className="md:text-right">
                      <Button variant="outline" size="sm" onClick={() => onOpen(saleId)}>
                        Abonar
                      </Button>
                    </div>
                  )}
                  <div className="col-start-2 justify-self-end md:col-start-auto">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`Acciones de ${saleId ? debt.saleNumber : 'el saldo inicial'}`}
                          data-testid="account-debt-menu"
                        >
                          <IconDots className="size-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => (saleId ? onOpen(saleId) : router.push(openingBalancePath(openingBalanceId ?? '')))}
                        >
                          <IconEye className="size-4" aria-hidden="true" />
                          Ver detalle
                        </DropdownMenuItem>
                        {onWriteOff && (
                          <DropdownMenuItem
                            className="text-red-600 focus:text-red-700 dark:text-red-400"
                            onSelect={() =>
                              onWriteOff(
                                saleId
                                  ? { kind: 'SALE', id: saleId, saleNumber: debt.saleNumber ?? '', customerName, balance: debt.balance, paid: debt.paid }
                                  : {
                                      kind: 'OPENING_BALANCE',
                                      id: openingBalanceId ?? '',
                                      saleNumber: null,
                                      customerName,
                                      balance: debt.balance,
                                      paid: debt.paid,
                                    },
                              )
                            }
                          >
                            <IconAlertTriangle className="size-4 text-red-600 dark:text-red-400" aria-hidden="true" />
                            Dar por perdido
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function WrittenOff({
  account,
  onOpen,
  onUndo,
}: {
  account: Account
  onOpen: (saleId: string) => void
  onUndo: ((row: WrittenOffRowView) => void) | undefined
}) {
  const router = useRouter()
  const { rows } = account.writtenOff
  if (rows.length === 0) return null
  return (
    <Card data-testid="account-written-off">
      <CardHeader>
        <CardTitle>Saldos perdidos</CardTitle>
        <CardDescription>No suman en lo que debe ni entran en el abono repartido.</CardDescription>
      </CardHeader>
      <CardContent>
        <WrittenOffTable
          rows={rows}
          onUndo={onUndo}
          onOpen={(row) => (row.kind === 'SALE' ? onOpen(row.id) : router.push(openingBalancePath(row.id)))}
          linkCustomers={false}
          testId="account-written-off-row"
        />
      </CardContent>
    </Card>
  )
}

function Payments({ account, onOpen }: { account: Account; onOpen: (saleId: string) => void }) {
  const router = useRouter()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Abonos</CardTitle>
        <CardDescription>
          Cada abono se corrige o se borra desde su venta o su saldo inicial, mientras su turno siga abierto.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="text-sm">
          <div className={cn('hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid', PAYMENT_GRID)}>
            <span>Fecha</span>
            <span>Medio de pago</span>
            <span>Venta o saldo inicial</span>
            <span>Tienda</span>
            <span className="text-right">Monto</span>
          </div>
          {account.payments.length === 0 ? (
            <p className="px-3 py-6 text-muted-foreground" data-testid="account-no-payments">
              Todavía no hay abonos.
            </p>
          ) : (
            account.payments.map((payment) => (
              <button
                key={payment.id}
                type="button"
                data-testid="account-payment"
                onClick={() =>
                  payment.sale ? onOpen(payment.sale.id) : router.push(openingBalancePath(payment.openingBalance?.id ?? ''))
                }
                className={cn(
                  'grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 border-b px-3 py-3 text-left hover:bg-muted/50',
                  PAYMENT_GRID,
                )}
              >
                <span className="font-medium md:font-normal">{paymentDay(payment.paymentDate)}</span>
                <span className="order-last col-span-2 text-muted-foreground md:order-none md:col-span-1 md:text-foreground">
                  {payment.paymentMethod.name}
                  <span className="md:hidden"> · {paymentDebtLabel(payment)} · {payment.store.name}</span>
                </span>
                <span className="hidden md:inline">{paymentDebtLabel(payment)}</span>
                <span className="hidden md:inline">{payment.store.name}</span>
                <span className="text-right tabular-nums">{formatPurchaseMoney(payment.amount)}</span>
              </button>
            ))
          )}
        </div>
        {account.payments.length >= 50 && (
          <p className="px-3 pt-3 text-xs text-muted-foreground">Se muestran los 50 abonos más recientes.</p>
        )}
      </CardContent>
    </Card>
  )
}

export default function CustomerAccountScreen({ target }: { target: string }) {
  const [openSaleId, setOpenSaleId] = useState<string | null>(null)
  const [receiving, setReceiving] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [writingOff, setWritingOff] = useState<WriteOffSubject | null>(null)
  const [undoing, setUndoing] = useState<WrittenOffRowView | null>(null)
  const isOwner = useStore((state) => state.user?.role) === 'OWNER'
  const { data: account, isLoading, error, refetch } = useCustomerAccount(target)
  const collectionTarget = account ? collectionTargetOf(account.customer, account.summary.balance) : null
  const { data: collection, isError: collectionError, refetch: refetchCollection } = useCollectionMessage(collectionTarget)

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6" aria-busy="true" aria-label="Cargando la cuenta">
        <Back />
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!account) {
    const { title, hint } = accountErrorTextOf(error)
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
        <Back />
        <Card className="gap-0 py-0">
          <CardContent className="flex flex-col items-center gap-3 px-4 py-10 text-center" data-testid="account-error">
            <IconAlertTriangle className="size-7 text-red-600 dark:text-red-400" aria-hidden="true" />
            <div className="space-y-1" role="alert">
              <h2 className="font-semibold">{title}</h2>
              <p className="text-sm text-muted-foreground">{hint}</p>
            </div>
            <Button variant="outline" onClick={() => void refetch()}>
              <IconRefresh className="h-4 w-4" aria-hidden="true" />
              Reintentar
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const { customer, store, summary } = account
  const withoutCustomer = target === WITHOUT_CUSTOMER_TARGET
  const hint = salesInStoresText(summary, store)

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <Back />
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="break-words" data-testid="account-title">
              {accountTitle(customer)}
            </span>
            {customer && !customer.isActive && <Badge variant="secondary">Desactivado</Badge>}
          </h1>
          <p className="text-sm text-muted-foreground">{accountSubtitle(customer)}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {collectionTarget && !collectionError && collection && !collection.unavailable && (
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setCollecting(true)} data-testid="collection-button">
              <IconBrandWhatsapp className="size-4" aria-hidden="true" />
              Cobrar por WhatsApp
            </Button>
          )}
          {customer && summary.balance > 0 && (
            <Button className="flex-1 shrink-0 sm:flex-none" onClick={() => setReceiving(true)}>
              Recibir abono
            </Button>
          )}
        </div>
      </div>

      {collectionTarget && collectionError && (
        <Notice testId="collection-error">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <span role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {collectionErrorText}
            <Button variant="outline" size="sm" onClick={() => void refetchCollection()}>
              <IconRefresh className="size-4" aria-hidden="true" />
              Reintentar
            </Button>
          </span>
        </Notice>
      )}

      {customer && !collectionError && collection?.unavailable === 'NO_PHONE' && (
        <Notice testId="collection-no-phone">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {noPhoneText}{' '}
            {isOwner && (
              <Link href={editCustomerPath(customer)} className="underline underline-offset-2">
                Editar cliente
              </Link>
            )}
          </span>
        </Notice>
      )}

      {error && (
        <Notice testId="account-refresh-error">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <span role="alert">No se pudo actualizar la cuenta. Lo que ves puede estar desactualizado; se vuelve a intentar sola.</span>
        </Notice>
      )}

      {store && (
        <Notice testId="account-store-notice">
          <IconBuildingStore className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {customer ? `Ves solo lo que ${customer.firstName} debe en` : 'Ves solo las ventas sin cliente de'}{' '}
            <strong>{store.name}</strong>.
          </span>
        </Notice>
      )}
      {withoutCustomer && (
        <Notice testId="account-without-customer-notice">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Pueden ser personas distintas: aquí no hay abono repartido. Abona cada venta por separado.</span>
        </Notice>
      )}
      {customer && !customer.isActive && (
        <Notice testId="account-inactive-notice">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Está desactivado: no se le puede vender, pero sí recibirle abonos.</span>
        </Notice>
      )}

      <Card className="gap-0 py-0">
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4 sm:p-6">
          <div>
            <p className="text-sm text-muted-foreground">Saldo por cobrar</p>
            <p data-testid="account-balance" className="text-2xl font-bold tabular-nums sm:text-3xl">
              {formatPurchaseMoney(summary.balance)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {summaryBadges(summary, account.writtenOff.summary.stillLost).map((badge) => (
              <Badge
                key={badge.text}
                variant="outline"
                className={cn(
                  badge.tone === 'danger' && 'border-red-300 bg-red-500/10 text-red-600 dark:text-red-400',
                  badge.tone === 'muted' && 'border-transparent bg-muted text-muted-foreground',
                )}
              >
                {badge.text}
              </Badge>
            ))}
            {hint && <span className="text-muted-foreground">{hint}</span>}
          </div>
        </CardContent>
      </Card>

      <Debts account={account} onOpen={setOpenSaleId} onWriteOff={isOwner ? setWritingOff : null} />
      <WrittenOff account={account} onOpen={setOpenSaleId} onUndo={isOwner ? setUndoing : undefined} />
      <Payments account={account} onOpen={setOpenSaleId} />

      {customer && receiving && (
        <SplitAbonoDialog
          open
          onOpenChange={setReceiving}
          customer={customer}
          balance={summary.balance}
          store={store}
        />
      )}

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

      {writingOff && (
        <WriteOffDialog subject={writingOff} open onOpenChange={(open) => !open && setWritingOff(null)} />
      )}

      {collecting && collectionTarget && (
        <CollectionDialog customerId={collectionTarget} open onOpenChange={setCollecting} />
      )}

      {openSaleId && (
        <SaleDetailDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setOpenSaleId(null)
              void refetch()
            }
          }}
          saleId={openSaleId}
        />
      )}
    </div>
  )
}
