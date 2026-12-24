"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { IconCheck, IconChevronRight, IconFileTypeXls, IconLoader2, IconPlus } from "@tabler/icons-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useAccountsPayableExcel, useAccountsPayableSummary, useSuppliersWithBalance } from "@/hooks/useAccountsPayable"
import { cn } from "@/lib/utils"
import { formatPurchaseMoney } from "../../purchases/features/purchase-payments"
import { countText, nextDueText, upcomingText } from "./accounts-payable"
import OpeningBalanceSupplierDialog from "./opening-balance-supplier-dialog"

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
    <Card className={cn("gap-0 py-0", danger && "border-red-300 bg-red-50 dark:border-red-500/40 dark:bg-red-500/10")}>
      <CardContent className="space-y-1 p-4 sm:p-6">
        <p className={cn("text-sm", danger ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{label}</p>
        <p
          data-testid={testId}
          className={cn("text-2xl font-bold tabular-nums sm:text-3xl", danger && "text-red-600 dark:text-red-400")}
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
    <div className="space-y-4" aria-busy="true" aria-label="Cargando cuentas por pagar">
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  )
}

function Empty() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-4 py-10 text-center sm:py-14">
        <div className="flex size-14 items-center justify-center rounded-full bg-green-500/10 text-green-600">
          <IconCheck className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">No le debes nada a ningún proveedor</h2>
          <p className="text-sm text-muted-foreground">Cuando recibas una compra y quede debiendo, aparece aquí.</p>
        </div>
        <div className="w-full max-w-lg space-y-2 rounded-lg border p-4 text-left text-sm">
          <p className="font-semibold">¿Ya le debías a alguien antes de usar POS Ágil?</p>
          <p>
            1. Si la compra no está en POS Ágil, abre el proveedor y usa <strong>Anotar saldo inicial</strong>.
          </p>
          <p>
            2. Si la compra ya está y dice <strong>Sin datos de pago</strong>, ábrela y usa <strong>Todavía la debo</strong>.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-2">
            <Link href="/dashboard/suppliers">Ir a Proveedores</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export default function AccountsPayableScreen() {
  const router = useRouter()
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const [annotating, setAnnotating] = useState(false)
  const summary = useAccountsPayableSummary()
  const page = useSuppliersWithBalance(cursors[cursors.length - 1])
  const excel = useAccountsPayableExcel()

  const loading = summary.isLoading || (page.isLoading && !page.data)
  const failed = summary.isError || page.isError
  const data = summary.data
  const rows = page.data?.data ?? []
  const nextCursor = page.data?.pageInfo.nextCursor ?? null

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cuentas por pagar</h1>
          <p className="text-sm text-muted-foreground">
            Lo que les debes a tus proveedores. Los pagos no tocan la caja ni el turno.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 self-start">
          {!loading && !failed && data && data.suppliers > 0 && (
            <Button
              variant="outline"
              data-testid="payable-excel"
              disabled={excel.isDownloading}
              aria-busy={excel.isDownloading}
              onClick={() => void excel.download()}
            >
              {excel.isDownloading ? (
                <IconLoader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <IconFileTypeXls className="h-4 w-4" aria-hidden="true" />
              )}
              {excel.isDownloading ? "Preparando Excel…" : "Descargar Excel"}
            </Button>
          )}
          <Button variant="outline" onClick={() => setAnnotating(true)}>
            <IconPlus className="h-4 w-4" />
            Anotar saldo inicial
          </Button>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : failed || !data ? (
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-destructive" role="alert">
              No se pudieron cargar las cuentas por pagar.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                void summary.refetch()
                void page.refetch()
              }}
            >
              Reintentar
            </Button>
          </CardContent>
        </Card>
      ) : data.suppliers === 0 ? (
        <Empty />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <SummaryCard
              testId="payable-total"
              label="Total por pagar"
              value={formatPurchaseMoney(data.total)}
              hint={`${countText(data.suppliers)}, incluye desactivados`}
            />
            <SummaryCard
              testId="payable-overdue"
              label="Vencido"
              value={formatPurchaseMoney(data.overdue)}
              hint={data.overdue > 0 ? countText(data.overdueSuppliers) : "Nada vencido"}
              danger={data.overdue > 0}
            />
            <SummaryCard
              testId="payable-upcoming"
              label="Próximos 7 días"
              value={formatPurchaseMoney(data.upcoming.amount)}
              hint={upcomingText(data.upcoming)}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Proveedores con saldo</CardTitle>
              <CardDescription>
                Primero los que tienen algo vencido. Las compras pendientes y las que dicen «Sin datos de pago» no suman.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-sm">
                <div className="hidden grid-cols-[minmax(0,2fr)_9rem_8rem_minmax(0,1.5fr)_1.5rem] gap-4 border-b px-3 py-2 text-muted-foreground md:grid">
                  <span>Proveedor</span>
                  <span className="text-right">Saldo</span>
                  <span>Vencido</span>
                  <span>Próxima fecha</span>
                  <span className="sr-only">Abrir</span>
                </div>
                {rows.map((row) => (
                  <Link
                    key={row.supplier.id}
                    href={`/dashboard/accounts-payable/${row.supplier.id}`}
                    data-testid="payable-supplier"
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3 hover:bg-muted/50 md:grid-cols-[minmax(0,2fr)_9rem_8rem_minmax(0,1.5fr)_1.5rem]"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <span className="truncate">{row.supplier.name}</span>
                        {!row.supplier.isActive && <Badge variant="secondary">Desactivado</Badge>}
                      </p>
                      {row.supplier.taxId && <p className="text-xs text-muted-foreground">NIT {row.supplier.taxId}</p>}
                    </div>
                    <p className="text-right font-bold tabular-nums">{formatPurchaseMoney(row.balance)}</p>
                    <div className="col-span-2 flex flex-wrap items-center gap-2 md:col-span-1 md:contents">
                      <span className="md:block">
                        {row.overdue > 0 ? (
                          <Badge
                            variant="outline"
                            className="border-transparent bg-red-500/10 text-red-600 dark:text-red-400"
                          >
                            {formatPurchaseMoney(row.overdue)}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </span>
                      <span className="text-muted-foreground md:text-foreground">{nextDueText(row)}</span>
                    </div>
                    <IconChevronRight className="hidden size-4 text-muted-foreground md:block" aria-hidden="true" />
                  </Link>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-4">
                <span className="text-sm text-muted-foreground">{countText(data.suppliers)}</span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={cursors.length === 1}
                    onClick={() => setCursors((current) => current.slice(0, -1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!nextCursor}
                    onClick={() => nextCursor && setCursors((current) => [...current, nextCursor])}
                  >
                    Siguiente
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <OpeningBalanceSupplierDialog
        open={annotating}
        onOpenChange={setAnnotating}
        onCreated={(id) => router.push(`/dashboard/purchases/${id}`)}
      />
    </div>
  )
}
