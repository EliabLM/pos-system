'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { IconAlertTriangle, IconArrowLeft, IconEdit, IconInfoCircle, IconRefresh, IconTrash } from '@tabler/icons-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useCustomerOpeningBalance,
  useDeleteCustomerOpeningBalance,
  type CustomerOpeningBalanceView,
} from '@/hooks/useAccountsReceivable'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import { formatPurchaseMoney } from '../../purchases/features/purchase-payments'
import { accountPathOf, debtDueText, debtStateOf, paymentDay } from './customer-account'
import { deleteText, notedText } from './opening-balance'
import OpeningBalanceDialog from './opening-balance-dialog'

const nameOf = (balance: CustomerOpeningBalanceView) => `${balance.customer.firstName} ${balance.customer.lastName}`.trim()

function Back({ balance }: { balance?: CustomerOpeningBalanceView }) {
  return (
    <Link
      href={balance ? accountPathOf(balance.customer) : '/dashboard/accounts-receivable'}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <IconArrowLeft className="size-4" aria-hidden="true" />
      {balance ? nameOf(balance) : 'Cuentas por cobrar'}
    </Link>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="break-words">{children}</div>
    </div>
  )
}

function DeleteDialog({
  balance,
  open,
  onOpenChange,
}: {
  balance: CustomerOpeningBalanceView
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const remove = useDeleteCustomerOpeningBalance(balance.id)
  const [error, setError] = useState<string | null>(null)
  const name = nameOf(balance)

  const confirm = async () => {
    setError(null)
    try {
      await remove.mutateAsync()
      toast.success(`Saldo inicial de ${name} borrado.`)
      onOpenChange(false)
      router.push(accountPathOf(balance.customer))
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : 'No se pudo borrar. Inténtalo de nuevo.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar el saldo inicial de {name}?</DialogTitle>
          <DialogDescription className="text-foreground">{deleteText(name, balance.balance)}</DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => void confirm()}>
            {remove.isPending ? 'Borrando...' : 'Borrar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function OpeningBalanceScreen({ id }: { id: string }) {
  const isOwner = useStore((state) => state.user?.role) === 'OWNER'
  const { data: balance, isLoading, error, refetch } = useCustomerOpeningBalance(id)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6" aria-busy="true" aria-label="Cargando el saldo inicial">
        <Back />
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (!balance) {
    const missing = typeof error === 'object' && error !== null && 'status' in error && error.status === 404
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
        <Back />
        <Card className="gap-0 py-0">
          <CardContent className="flex flex-col items-center gap-3 px-4 py-10 text-center" data-testid="opening-balance-error">
            <IconAlertTriangle className="size-7 text-red-600 dark:text-red-400" aria-hidden="true" />
            <div className="space-y-1" role="alert">
              <h2 className="font-semibold">{missing ? 'No encontramos ese saldo inicial' : 'No se pudo cargar el saldo inicial'}</h2>
              <p className="text-sm text-muted-foreground">
                {missing ? 'Puede que lo hayan borrado. Vuelve a Cuentas por cobrar.' : 'Revisa tu conexión e inténtalo de nuevo.'}
              </p>
            </div>
            {!missing && (
              <Button variant="outline" onClick={() => void refetch()}>
                <IconRefresh className="h-4 w-4" aria-hidden="true" />
                Reintentar
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  const name = nameOf(balance)
  const locked = isOwner && !balance.canChange
  const state = debtStateOf(balance.state)

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <Back balance={balance} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl" data-testid="opening-balance-title">
            Saldo inicial de {name}
          </h1>
          <p className="text-sm text-muted-foreground">Lo que debía antes de usar POS Ágil · no es una venta</p>
        </div>
        {isOwner && (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" disabled={!balance.canChange} onClick={() => setEditing(true)}>
              <IconEdit className="size-4" aria-hidden="true" />
              Editar
            </Button>
            <Button
              variant="outline"
              disabled={!balance.canChange}
              onClick={() => setDeleting(true)}
              className={cn(balance.canChange && 'text-red-600 hover:text-red-700 dark:text-red-400')}
            >
              <IconTrash className="size-4" aria-hidden="true" />
              Borrar
            </Button>
          </div>
        )}
      </div>

      {!isOwner && (
        <p data-testid="opening-balance-owner-only" className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Solo el propietario anota, edita o borra saldos iniciales.</span>
        </p>
      )}
      {locked && (
        <p data-testid="opening-balance-locked" className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Ya tiene abonos: no se puede editar ni borrar. Si el abono está mal, corrígelo o bórralo mientras su turno siga abierto.</span>
        </p>
      )}

      <Card className="gap-0 py-0">
        <CardContent className="grid grid-cols-2 gap-4 p-4 text-sm sm:p-6 md:grid-cols-6">
          <Fact label="Tienda">{balance.store.name}</Fact>
          <Fact label="Monto">
            <span className="tabular-nums">{formatPurchaseMoney(balance.amount)}</span>
          </Fact>
          <Fact label="Vence">
            <span className="flex flex-wrap items-center gap-2">
              <span className={cn(balance.state === 'OVERDUE' && 'font-semibold text-red-600 dark:text-red-400')}>
                {debtDueText(balance)}
              </span>
              {balance.state === 'OVERDUE' && (
                <Badge variant="outline" className={state.className}>
                  {state.label}
                </Badge>
              )}
            </span>
          </Fact>
          <Fact label="Abonado">
            <span className="tabular-nums">{formatPurchaseMoney(balance.paid)}</span>
          </Fact>
          <Fact label="Falta">
            <span className="font-semibold tabular-nums" data-testid="opening-balance-balance">
              {formatPurchaseMoney(balance.balance)}
            </span>
          </Fact>
          <Fact label="Anotado">{notedText(balance)}</Fact>
        </CardContent>
      </Card>

      {balance.notes && (
        <Card className="gap-0 py-0">
          <CardContent className="space-y-1 p-4 text-sm sm:p-6">
            <p className="text-xs text-muted-foreground">Nota</p>
            <p className="break-words">{balance.notes}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Abonos</CardTitle>
          <CardDescription>Se reciben desde la cuenta del cliente, con «Recibir abono».</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-sm">
            <div className="hidden grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_8rem] gap-4 border-b px-3 py-2 text-muted-foreground md:grid">
              <span>Fecha</span>
              <span>Medio de pago</span>
              <span>Tienda</span>
              <span className="text-right">Monto</span>
            </div>
            {balance.payments.length === 0 ? (
              <p className="px-3 py-6 text-muted-foreground" data-testid="opening-balance-no-payments">
                Todavía no hay abonos.
              </p>
            ) : (
              balance.payments.map((payment) => (
                <div
                  key={payment.id}
                  className="grid grid-cols-[1fr_auto] gap-x-4 border-b px-3 py-3 md:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_8rem]"
                >
                  <span>{paymentDay(payment.paymentDate)}</span>
                  <span className="hidden md:inline">{payment.paymentMethod.name}</span>
                  <span className="hidden md:inline">{balance.store.name}</span>
                  <span className="text-right tabular-nums">{formatPurchaseMoney(payment.amount)}</span>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {isOwner && balance.canChange && (
        <>
          <OpeningBalanceDialog open={editing} onOpenChange={setEditing} balance={balance} />
          <DeleteDialog balance={balance} open={deleting} onOpenChange={setDeleting} />
        </>
      )}
    </div>
  )
}
