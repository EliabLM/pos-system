"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertTriangle, IconClock, IconInfoCircle, IconLoader2, IconRefresh } from "@tabler/icons-react"
import { ApiClientError } from "@pos/api-client"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useCustomerPaymentAllocation,
  useRecordSplitCustomerPayment,
  type SplitCustomerPaymentInput,
} from "@/hooks/useAccountsReceivable"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { useMyOpenShift } from "@/hooks/useShifts"
import { apiErrorMessage } from "@/lib/api/errors"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { formatPurchaseMoney } from "../../purchases/features/purchase-payments"
import {
  abonoAmountError,
  abonoFailureOf,
  bodyToSend,
  frozenAfter,
  abonoChangedText,
  abonoLineSubtitle,
  abonoLineTitle,
  abonoSavedText,
  abonoShiftText,
  abonoSubmitLabel,
  allocationHint,
  owedHint,
  type AbonoLine,
} from "./split-abono"

type StoreRef = { id: string; name: string }

interface FrozenAttempt {
  input: SplitCustomerPaymentInput
  lines: AbonoLine[]
}

interface SplitAbonoDialogProps {
  customer: { id: string; firstName: string; lastName: string }
  balance: number
  store: StoreRef | null
  open: boolean
  onOpenChange: (open: boolean) => void
}


export default function SplitAbonoDialog(props: SplitAbonoDialogProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={props.open} onOpenChange={(open) => (busy && !open ? undefined : props.onOpenChange(open))}>
      {props.open && <SplitAbonoForm {...props} onBusyChange={setBusy} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const useDebounced = <T,>(value: T, ms: number): T => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

const fullName = (customer: SplitAbonoDialogProps["customer"]) => `${customer.firstName} ${customer.lastName}`.trim()

function Allocation({
  lines,
  typed,
  loading,
  error,
  onRetry,
  hint,
}: {
  lines: AbonoLine[] | undefined
  typed: boolean
  loading: boolean
  error: string | null
  onRetry: () => void
  hint: string
}) {
  return (
    <section className="rounded-lg border bg-muted/40 p-3 sm:p-4" aria-label="Así se reparte" data-testid="abono-allocation">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold">Así se reparte</h3>
        {loading && <IconLoader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {!lines && error ? (
        <div className="flex flex-wrap items-center gap-3 pt-3" role="alert" data-testid="abono-preview-error">
          <p className="text-sm text-destructive">No se pudo calcular el reparto. {error}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <IconRefresh className="size-4" aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : !lines ? (
        <p className="pt-3 text-sm text-muted-foreground">
          {typed && loading ? "Calculando el reparto…" : "Escribe el monto para ver cómo se reparte."}
        </p>
      ) : (
        <div className="pt-2 text-sm">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 border-b px-1 py-2 text-muted-foreground sm:gap-x-6 sm:px-3">
            <span>Venta</span>
            <span className="text-right">Se abona</span>
            <span className="min-w-16 text-right">Queda</span>
          </div>
          {lines.map((line) => (
            <div
              key={line.saleId}
              data-testid="abono-line"
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b px-1 py-2.5 last:border-b-0 sm:gap-x-6 sm:px-3"
            >
              <div className="min-w-0">
                <p className="break-words">{abonoLineTitle(line)}</p>
                <p className="break-words text-xs text-muted-foreground">{abonoLineSubtitle(line)}</p>
              </div>
              <span className="text-right font-semibold tabular-nums">
                {line.amount > 0 ? formatPurchaseMoney(line.amount) : "—"}
              </span>
              <span className="min-w-16 text-right tabular-nums">{formatPurchaseMoney(line.remaining)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function NoShift({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="break-words">{title}</DialogTitle>
      </DialogHeader>
      <Alert variant="destructive" role="alert" data-testid="abono-no-shift" className="border-destructive">
        <IconAlertTriangle className="size-4" aria-hidden="true" />
        <AlertDescription>
          <p>
            <strong>No tienes un turno abierto.</strong> Los abonos entran en tu turno, como un cobro. Abre tu turno para
            recibirlo. Si tu turno está en cierre, termina el cierre y abre otro.
          </p>
        </AlertDescription>
      </Alert>
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button asChild>
          <Link href="/dashboard/shifts">
            <IconClock className="size-4" aria-hidden="true" />
            Abrir turno
          </Link>
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function SplitAbonoForm({
  customer,
  balance: initialBalance,
  store,
  onOpenChange,
  onBusyChange,
}: Omit<SplitAbonoDialogProps, "open"> & { onBusyChange: (busy: boolean) => void }) {
  const title = `Recibir abono de ${fullName(customer)}`
  const shift = useMyOpenShift()
  const methods = useActivePaymentMethods()
  const record = useRecordSplitCustomerPayment(customer.id)
  useEffect(() => {
    onBusyChange(record.isPending)
    return () => onBusyChange(false)
  }, [record.isPending, onBusyChange])

  const [amount, setAmount] = useState<number>(Number.NaN)
  const [paymentMethodId, setPaymentMethodId] = useState("")
  const [notes, setNotes] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [changed, setChanged] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [noShift, setNoShift] = useState(false)
  const [frozen, setFrozen] = useState<FrozenAttempt | null>(null)
  const seenLines = useRef<AbonoLine[]>([])

  const selectableMethods = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  useEffect(() => {
    if (paymentMethodId || selectableMethods.length === 0) return
    setPaymentMethodId((selectableMethods.find((method) => method.type === "CASH") ?? selectableMethods[0])?.id ?? "")
  }, [paymentMethodId, selectableMethods])

  const positive = Number.isFinite(amount) && amount > 0
  const allocation = useCustomerPaymentAllocation(customer.id, useDebounced(positive ? amount : null, 300))
  const balance = allocation.data?.balance ?? initialBalance
  const capped = positive && Math.round(amount * 100) > Math.round(balance * 100)
  const amountError = abonoAmountError(amount, balance, customer.firstName, store)
  const preview = positive && allocation.data?.amount === amount ? allocation.data : undefined
  const previewError = positive && !preview && allocation.isError ? apiErrorMessage(allocation.error) : null
  const locked = record.isPending || frozen !== null
  const methodError = submitted && !paymentMethodId ? "Escoge con qué pagó." : null
  const canSave = positive && !amountError && !!preview && !!paymentMethodId && preview.lines.some((line) => line.amount > 0)

  const openShift = shift.data
  if (shift.isLoading) {
    return (
      <DialogContent className="sm:max-w-2xl" aria-busy="true">
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          <DialogDescription>Buscando tu turno abierto…</DialogDescription>
        </DialogHeader>
        <Skeleton className="h-40 w-full" />
      </DialogContent>
    )
  }
  if (noShift || (!shift.isError && (!openShift || openShift.shift.status !== "OPEN"))) {
    return <NoShift title={title} onClose={() => onOpenChange(false)} />
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (record.isPending) return
    const fresh: FrozenAttempt | null =
      canSave && preview
        ? {
            lines: preview.lines,
            input: {
              amount,
              paymentMethodId,
              notes: notes.trim() || null,
              allocation: preview.lines
                .filter((line) => line.amount > 0)
                .map((line) => ({ saleId: line.saleId, amount: line.amount })),
            },
          }
        : null
    const attempt = bodyToSend(frozen, fresh)
    if (!attempt) return
    setFailed(null)
    seenLines.current = attempt.lines
    try {
      const result = await record.mutateAsync(attempt.input)
      setFrozen(null)
      toast.success(abonoSavedText(result, customer.firstName, store))
      onOpenChange(false)
    } catch (error) {
      const status = error instanceof ApiClientError ? error.status : null
      const detail = error instanceof ApiClientError ? (error.problem.detail ?? "") : ""
      const failure = abonoFailureOf(status, detail)
      setFrozen(frozenAfter(failure, attempt))
      if (failure === "shift") {
        setNoShift(true)
        return
      }
      if (failure === "changed") {
        const fresher = await allocation.refetch()
        setChanged(abonoChangedText(seenLines.current, fresher.data?.lines ?? []))
        return
      }
      setFailed(failure === "network" ? "network" : apiErrorMessage(error))
    }
  }

  const networkFailure = failed === "network" && frozen !== null
  const amountHint = !frozen && amountError && (submitted || capped) ? amountError : null

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          {!changed && (
            <DialogDescription>
              {store ? "POS reparte el abono entre lo que debe en tu tienda." : "POS reparte el abono entre lo que debe."}
            </DialogDescription>
          )}
        </DialogHeader>

        {changed && !failed && (
          <Alert variant="destructive" role="alert" data-testid="abono-changed" className="border-destructive">
            <IconAlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>
              <p>
                <strong>El reparto cambió.</strong> {changed} No se guardó nada: revisa cómo queda y confirma.
              </p>
            </AlertDescription>
          </Alert>
        )}
        {failed && (
          <Alert variant="destructive" role="alert" data-testid="abono-failed" className="border-destructive">
            <IconAlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>
              {networkFailure ? (
                <p>
                  <strong>No se pudo guardar el abono.</strong> Revisa tu conexión y vuelve a intentarlo: si ya había
                  quedado, no se cobra dos veces.
                </p>
              ) : (
                <p>{failed}</p>
              )}
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="abono-amount">
              Monto que entregó <Required />
            </Label>
            <NumericFormat
              id="abono-amount"
              value={moneyInputValue(amount)}
              onValueChange={(values: NumberFormatValues) => setAmount(values.floatValue ?? Number.NaN)}
              customInput={Input}
              prefix="$ "
              {...moneyInputProps}
              decimalScale={2}
              placeholder="$ 0"
              disabled={locked}
              aria-invalid={!!amountHint}
              autoFocus
            />
            {amountHint ? (
              <p className="text-sm text-destructive" data-testid="abono-amount-error">
                {amountHint}
              </p>
            ) : (
              <p className="break-words text-xs text-muted-foreground" data-testid="abono-owed">
                {owedHint(customer.firstName, balance, store)}
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="abono-method">
              Medio de pago <Required />
            </Label>
            <Select value={paymentMethodId} onValueChange={setPaymentMethodId} disabled={locked}>
              <SelectTrigger id="abono-method" className="w-full" aria-invalid={!!methodError}>
                <SelectValue placeholder="Escoge el medio" />
              </SelectTrigger>
              <SelectContent>
                {selectableMethods.map((method) => (
                  <SelectItem key={method.id} value={method.id}>
                    {method.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {methodError ? (
              <p className="text-sm text-destructive">{methodError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Crédito no aplica para abonos.</p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="abono-notes">Nota (opcional)</Label>
          <Input
            id="abono-notes"
            value={notes}
            maxLength={500}
            disabled={locked}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        {openShift && (
          <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2.5 text-sm" data-testid="abono-shift">
            <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{abonoShiftText(openShift.shift)}</span>
          </p>
        )}

        <Allocation
          lines={frozen ? frozen.lines : preview?.lines}
          typed={positive}
          loading={positive && allocation.isFetching}
          error={previewError}
          onRetry={() => void allocation.refetch()}
          hint={allocationHint(capped, store)}
        />

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={record.isPending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={record.isPending || (!frozen && !canSave)}>
            {record.isPending ? (
              <>
                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                Guardando...
              </>
            ) : networkFailure ? (
              <>
                <IconRefresh className="size-4" aria-hidden="true" />
                Reintentar
              </>
            ) : (
              abonoSubmitLabel(amountError ? Number.NaN : amount, !!changed)
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
