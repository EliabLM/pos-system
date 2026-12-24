"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { IconArrowLeft, IconInfoCircle, IconPlus } from "@tabler/icons-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useSupplierAccount, type SupplierAccountView } from "@/hooks/useAccountsPayable"
import { formatPurchaseMoney, purchaseStateOf } from "../../purchases/features/purchase-payments"
import OpeningBalanceDialog from "../../purchases/features/opening-balance-dialog"
import { debtPlanText, debtStateOf, nextDueText, paidAndDiscounted, shortDay } from "./accounts-payable"
import { openingBalanceTitle } from "../../purchases/features/opening-balance"
import { paymentTargetText } from "./split-payment"
import SplitPaymentDialog from "./split-payment-dialog"

type Account = SupplierAccountView

const debtTitle = (debt: Pick<Account["debts"][number], "kind" | "balanceDate" | "purchaseNumber">): string =>
  debt.kind === "OPENING_BALANCE" && debt.balanceDate ? openingBalanceTitle(debt.balanceDate) : debt.purchaseNumber

const dayOf = (iso: string) => shortDay(iso.slice(0, 10), true)

const otherTitle = (other: Account["others"][number]) =>
  other.kind === "OPENING_BALANCE" && other.balanceDate
    ? `Saldo inicial · ${shortDay(other.balanceDate, true)}`
    : `${other.purchaseNumber} · ${dayOf(other.purchaseDate)}`

function otherNote(other: Account["others"][number]): string {
  if (other.status === "PENDING") return other.paid > 0 ? `Anticipo ${formatPurchaseMoney(other.paid)}` : "Sin anticipos"
  if (other.paymentStatus === "PAID") return other.paid > 0 ? "Pagada" : "Pagada al recibirla"
  return "Recibida antes de Cuentas por pagar"
}

function Debts({ account }: { account: Account }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lo que le debes</CardTitle>
        <CardDescription>Compras recibidas y saldos iniciales con saldo, con su plan.</CardDescription>
      </CardHeader>
      <CardContent>
        {account.debts.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground" data-testid="no-debts">
            No le debes nada a este proveedor.
          </p>
        ) : (
          <div className="text-sm">
            <div className="hidden grid-cols-[minmax(0,2fr)_7rem_8rem_8rem_minmax(0,1.3fr)_6rem] gap-4 border-b px-3 py-2 text-muted-foreground lg:grid">
              <span>Compra o saldo inicial</span>
              <span className="text-right">Total</span>
              <span className="text-right">Pagado y rebajas</span>
              <span className="text-right">Saldo</span>
              <span>Próxima cuota</span>
              <span>Estado</span>
            </div>
            {account.debts.map((debt) => {
              const state = debtStateOf(debt)
              return (
                <Link
                  key={debt.id}
                  href={`/dashboard/purchases/${debt.id}`}
                  data-testid="supplier-debt"
                  className="grid grid-cols-2 items-center gap-x-4 gap-y-1 border-b px-3 py-3 hover:bg-muted/50 lg:grid-cols-[minmax(0,2fr)_7rem_8rem_8rem_minmax(0,1.3fr)_6rem]"
                >
                  <div className="col-span-2 min-w-0 lg:col-span-1">
                    <p className="font-medium">
                      {debt.kind === "OPENING_BALANCE" ? debtTitle(debt) : `${debt.purchaseNumber} · ${dayOf(debt.purchaseDate)}`}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">{debtPlanText(debt)}</p>
                  </div>
                  <p className="text-muted-foreground lg:text-right lg:text-foreground">
                    <span className="lg:hidden">Total </span>
                    <span className="tabular-nums">{formatPurchaseMoney(debt.total)}</span>
                  </p>
                  <p className="text-right text-muted-foreground lg:text-foreground">
                    <span className="lg:hidden">Pagado y rebajas </span>
                    <span className="tabular-nums">{formatPurchaseMoney(paidAndDiscounted(debt))}</span>
                  </p>
                  <p className="font-bold tabular-nums lg:text-right">
                    <span className="mr-1 text-sm font-normal text-muted-foreground lg:hidden">Saldo</span>
                    {formatPurchaseMoney(debt.balance)}
                  </p>
                  <p className="text-right text-muted-foreground lg:text-left lg:text-foreground">
                    <span className="lg:hidden">Próxima </span>
                    {nextDueText({ overdue: debt.overdue, next: debt.nextInstallment })}
                  </p>
                  <div className="col-span-2 lg:col-span-1">
                    <Badge variant="outline" className={state.className}>
                      {state.label}
                    </Badge>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Others({ account }: { account: Account }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Otras compras</CardTitle>
        <CardDescription>No suman a lo que le debes.</CardDescription>
      </CardHeader>
      <CardContent>
        {account.others.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">Ninguna.</p>
        ) : (
          <div className="text-sm">
            {account.others.map((other) => {
              const state = purchaseStateOf({ status: other.status, paymentStatus: other.paymentStatus, overdue: 0 })
              return (
                <Link
                  key={other.id}
                  href={`/dashboard/purchases/${other.id}`}
                  data-testid="supplier-other"
                  className="flex items-center justify-between gap-3 border-b py-3 hover:bg-muted/50"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{otherTitle(other)}</p>
                    <p className="break-words text-xs text-muted-foreground">{otherNote(other)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular-nums">{formatPurchaseMoney(other.total)}</span>
                    <Badge variant="outline" className={state.className}>
                      {state.label}
                    </Badge>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Discounts({ account }: { account: Account }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rebajas</CardTitle>
        <CardDescription>Lo que el proveedor te descontó. Bajan el saldo, pero no son pagos.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="text-sm">
          {account.discounts.map((discount) => (
            <Link
              key={discount.id}
              href={`/dashboard/purchases/${discount.purchaseId}`}
              data-testid="supplier-discount-line"
              className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b py-3 hover:bg-muted/50"
            >
              <span className="font-medium">{shortDay(discount.discountDate, true)}</span>
              <span className="text-right font-medium tabular-nums">{formatPurchaseMoney(discount.amount)}</span>
              <span className="min-w-0 break-words text-muted-foreground">
                {discount.reason} ·{" "}
                {discount.kind === "OPENING_BALANCE" && discount.balanceDate
                  ? `Saldo inicial ${shortDay(discount.balanceDate)}`
                  : discount.purchaseNumber}
              </span>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function Payments({ account }: { account: Account }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pagos</CardTitle>
        <CardDescription>Cada pago se edita o se borra desde su compra.</CardDescription>
      </CardHeader>
      <CardContent>
        {account.payments.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">Todavía no hay pagos.</p>
        ) : (
          <div className="text-sm">
            {account.payments.map((payment) => (
              <Link
                key={payment.id}
                href={`/dashboard/purchases/${payment.purchaseId}`}
                data-testid="supplier-payment-line"
                className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b py-3 hover:bg-muted/50"
              >
                <span className="font-medium">{shortDay(payment.paymentDate, true)}</span>
                <span className="text-right font-medium tabular-nums">{formatPurchaseMoney(payment.amount)}</span>
                <span className="min-w-0 break-words text-muted-foreground">
                  {payment.paymentMethod.name} · {paymentTargetText(payment)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default function SupplierAccountScreen({ supplierId }: { supplierId: string }) {
  const router = useRouter()
  const [paying, setPaying] = useState(false)
  const [annotating, setAnnotating] = useState(false)
  const { data: account, isLoading, isError, refetch } = useSupplierAccount(supplierId)

  const back = (
    <Link
      href="/dashboard/accounts-payable"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <IconArrowLeft className="size-4" aria-hidden="true" />
      Cuentas por pagar
    </Link>
  )

  if (isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6" aria-busy="true">
        {back}
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError || !account) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
        {back}
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-destructive" role="alert">
              No se pudo cargar el proveedor.
            </p>
            <Button variant="outline" onClick={() => void refetch()}>
              Reintentar
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const { supplier } = account
  const contact = [supplier.contactName, supplier.taxId ? `NIT ${supplier.taxId}` : null].filter(Boolean).join(" · ")

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      {back}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="break-words">{supplier.name}</span>
            {!supplier.isActive && <Badge variant="secondary">Desactivado</Badge>}
          </h1>
          {contact && <p className="text-sm text-muted-foreground">{contact}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {supplier.isActive && (
            <Button variant="outline" onClick={() => setAnnotating(true)}>
              <IconPlus className="h-4 w-4" />
              Anotar saldo inicial
            </Button>
          )}
          {account.debts.length > 0 && <Button onClick={() => setPaying(true)}>Registrar pago</Button>}
        </div>
      </div>

      {!supplier.isActive && (
        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Está desactivado: no aparece al crear compras, pero puedes seguir registrándole pagos. No se puede borrar si
            tiene compras o saldos iniciales.
          </p>
        </div>
      )}

      <Card className="gap-0 py-0">
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4 sm:p-6">
          <div>
            <p className="text-sm text-muted-foreground">Saldo por pagar</p>
            <p data-testid="supplier-balance" className="text-2xl font-bold tabular-nums sm:text-3xl">
              {formatPurchaseMoney(account.balance)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {account.overdue > 0 && (
              <Badge variant="outline" className="border-red-300 bg-red-500/10 text-red-600 dark:text-red-400">
                Vencido {formatPurchaseMoney(account.overdue)}
              </Badge>
            )}
            {account.next ? (
              <Badge variant="outline">
                Próxima: {shortDay(account.next.dueDate)} · {formatPurchaseMoney(account.next.amount)}
              </Badge>
            ) : account.balance > 0 && account.overdue === 0 ? (
              <Badge variant="outline">Sin plan · nunca sale vencido</Badge>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Debts account={account} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Others account={account} />
        <Payments account={account} />
      </div>
      {account.discounts.length > 0 && <Discounts account={account} />}

      <SplitPaymentDialog
        supplier={{ id: supplier.id, name: supplier.name }}
        balance={account.balance}
        open={paying}
        onOpenChange={setPaying}
        refreshBalance={async () => (await refetch()).data?.balance}
      />
      <OpeningBalanceDialog
        supplier={{ id: supplier.id, name: supplier.name }}
        open={annotating}
        onOpenChange={setAnnotating}
        onCreated={(created) => router.push(`/dashboard/purchases/${created.id}`)}
      />
    </div>
  )
}
