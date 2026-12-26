"use client"

import { useEffect, useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertCircle, IconAlertTriangle, IconCheck, IconPlus, IconRefresh } from "@tabler/icons-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import type { ReceivedBelowCostProduct } from "@pos/core/purchases"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useReceiptPhotos } from "@/hooks/useReceiptPhotos"
import { usePurchaseById, useReceivePurchase, type PurchaseDetail } from "@/hooks/usePurchases"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { cn } from "@/lib/utils"
import { FREQUENCIES, type PaymentPlanFrequency } from "./payment-plan"
import { RECEIPT_HINT, guardOpenChange, newPaymentIds } from "./payment-receipts"
import { day } from "./purchase-days"
import { formatPurchaseMoney, payableNow } from "./purchase-payments"
import ReceiptField from "./receipt-field"
import {
  owingSummary,
  receiveBody,
  receiveErrors,
  receivedMessage,
  receivesPayment,
  type ReceiveDraft,
  type ReceiveMode,
} from "./receive-payment"

interface ReceivePurchaseDialogProps {
  purchaseId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onReceived: (belowCost: ReceivedBelowCostProduct[], message: string) => void
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const MODES: { value: ReceiveMode; title: string; hint: string }[] = [
  { value: "full", title: "Pagada completa", hint: "Pagas hoy lo que falta." },
  { value: "owing", title: "Queda debiendo", hint: "Pago inicial y plan, si quieres." },
]

export default function ReceivePurchaseDialog({
  purchaseId,
  open,
  onOpenChange,
  onReceived,
}: ReceivePurchaseDialogProps) {
  const { data: purchase, isLoading } = usePurchaseById(open ? purchaseId : null)
  const [busy, setBusy] = useState(false)

  return (
    <Dialog open={open} onOpenChange={guardOpenChange(busy, onOpenChange)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {isLoading ? (
          <>
            <DialogHeader>
              <DialogTitle>Recibir Compra</DialogTitle>
              <DialogDescription>Confirma la recepción de los productos y cómo la pagas.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </>
        ) : purchase ? (
          <ReceiveForm purchase={purchase} onOpenChange={onOpenChange} onReceived={onReceived} onBusyChange={setBusy} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Recibir Compra</DialogTitle>
              <DialogDescription>Confirma la recepción de los productos y cómo la pagas.</DialogDescription>
            </DialogHeader>
            <div className="py-8 text-center text-muted-foreground">No se encontró la compra</div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReceiveForm({
  purchase,
  onOpenChange,
  onReceived,
  onBusyChange,
}: {
  purchase: PurchaseDetail
  onOpenChange: (open: boolean) => void
  onReceived: ReceivePurchaseDialogProps["onReceived"]
  onBusyChange: (busy: boolean) => void
}) {
  const receive = useReceivePurchase()
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const receipts = useReceiptPhotos()
  const [received, setReceived] = useState<{
    belowCost: ReceivedBelowCostProduct[]
    message: string
    targets: { purchaseId: string; paymentId: string }[]
  } | null>(null)
  const working = receive.isPending || receipts.uploading
  useEffect(() => {
    onBusyChange(working)
    return () => onBusyChange(false)
  }, [working, onBusyChange])
  const methods = useActivePaymentMethods()
  const selectable = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const defaultMethod = (selectable.find((method) => method.type === "CASH") ?? selectable[0])?.id ?? ""

  const remaining = payableNow(purchase) ?? 0
  const covered = remaining <= 0

  const [mode, setMode] = useState<ReceiveMode>("full")
  const [fullMethod, setFullMethod] = useState("")
  const [initial, setInitial] = useState<{ amount: number; methodId: string } | null>(null)
  const [planOn, setPlanOn] = useState(false)
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>("WEEKLY")
  const [installmentAmount, setInstallmentAmount] = useState<number>(NaN)
  const [firstDate, setFirstDate] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const methodOf = (chosen: string) => chosen || defaultMethod
  const draft: ReceiveDraft = {
    mode,
    methodId: methodOf(fullMethod),
    initial: initial ? { amount: initial.amount, methodId: methodOf(initial.methodId) } : null,
    plan: planOn
      ? { frequency, installmentAmount: frequency === "ONCE" ? null : installmentAmount, firstDate }
      : null,
  }
  const errors = receiveErrors(draft, remaining)
  const valid = covered || Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)
  const summary = owingSummary(draft, remaining, day)
  const once = frequency === "ONCE"
  const showReceipts = receiptsEnabled && !covered && receivesPayment(draft, remaining)

  const { count: photoCount, clear: clearPhotos } = receipts
  useEffect(() => {
    if (!showReceipts && photoCount > 0 && !received) clearPhotos()
  }, [showReceipts, photoCount, received, clearPhotos])

  const finish = (belowCost: ReceivedBelowCostProduct[], message: string) => {
    if (belowCost.length === 0) {
      toast.success(`Compra recibida. El inventario ha sido actualizado. ${message}`.trim())
    }
    onOpenChange(false)
    onReceived(belowCost, message)
  }

  const uploadPhotos = async (done: NonNullable<typeof received>): Promise<void> => {
    const failed = await receipts.send(done.targets)
    if (failed === 0) finish(done.belowCost, done.message)
  }

  const handleReceive = async () => {
    setSubmitted(true)
    if (!valid || working) return
    setServerError(null)
    try {
      const terms = receiveBody(draft, remaining)
      const result = await receive.mutateAsync({ purchaseId: purchase.id, ...(terms ? { terms } : {}) })
      const belowCost = result?.belowCost ?? []
      const message = result ? receivedMessage(result, day) : ""
      if (!showReceipts || receipts.count === 0 || !result) {
        finish(belowCost, message)
        return
      }
      const targets = newPaymentIds(purchase.payments, result.payments).map((paymentId) => ({
        purchaseId: purchase.id,
        paymentId,
      }))
      const done = { belowCost, message, targets }
      setReceived(done)
      await uploadPhotos(done)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "Error al recibir la compra")
    }
  }

  if (received && !receipts.uploading && receipts.failed > 0) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Compra recibida</DialogTitle>
          <DialogDescription>
            {purchase.purchaseNumber} · {purchase.supplier.name}
          </DialogDescription>
        </DialogHeader>
        <Alert variant="destructive" role="alert">
          <IconAlertTriangle className="size-4" />
          <AlertDescription>
            <p>
              <strong>
                {receipts.failed === 1
                  ? "La compra quedó recibida y pagada, pero 1 foto no subió."
                  : `La compra quedó recibida y pagada, pero ${receipts.failed} fotos no subieron.`}
              </strong>{" "}
              Revisa tu conexión y reintenta solo la foto; el pago no se repite.
            </p>
          </AlertDescription>
        </Alert>
        <ReceiptField tiles={receipts.tiles} hint={RECEIPT_HINT} locked />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => finish(received.belowCost, received.message)}>
            Cerrar sin la foto
          </Button>
          <Button type="button" onClick={() => void uploadPhotos(received)}>
            <IconRefresh className="size-4" />
            Reintentar la foto
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Recibir Compra</DialogTitle>
        <DialogDescription>Confirma la recepción de los productos y cómo la pagas.</DialogDescription>
      </DialogHeader>

      <div className="min-w-0 space-y-4">
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <dl className="grid grid-cols-2 gap-4 rounded-lg border p-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Compra</dt>
            <dd className="font-medium">{purchase.purchaseNumber}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted-foreground">Proveedor</dt>
            <dd className="font-medium break-words">{purchase.supplier.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Total</dt>
            <dd className="font-semibold">{formatPurchaseMoney(purchase.total)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Productos</dt>
            <dd className="font-medium">{purchase.purchaseItems.length}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 rounded-md bg-muted px-4 py-2.5 text-sm" data-testid="receive-balance">
          <span>
            Anticipos <strong>{formatPurchaseMoney(purchase.paid)}</strong>
          </span>
          <span>
            Falta por pagar{" "}
            <strong className={cn(covered && "text-green-600 dark:text-green-400")}>{formatPurchaseMoney(remaining)}</strong>
          </span>
        </div>

        {covered ? (
          <div className="flex gap-2 rounded-md bg-muted px-4 py-3 text-sm" data-testid="receive-covered">
            <IconCheck className="mt-0.5 size-4 shrink-0" />
            <p>
              Los anticipos cubren el total: al recibirla queda <strong>pagada</strong>. No hace falta decir cómo la pagas.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <h3 id="receive-how" className="text-sm font-semibold">
                ¿Cómo la pagas?
              </h3>
              <div role="radiogroup" aria-labelledby="receive-how" className="grid gap-2 sm:grid-cols-2">
                {MODES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={mode === option.value}
                    onClick={() => setMode(option.value)}
                    className={cn(
                      "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      mode === option.value ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                        mode === option.value ? "border-primary" : "border-muted-foreground/50",
                      )}
                    >
                      {mode === option.value && <span className="size-2 rounded-full bg-primary" />}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">{option.title}</span>
                      <span className="block text-sm text-muted-foreground">{option.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {mode === "full" ? (
              <div className="space-y-2">
                <Label htmlFor="receive-method">
                  Medio de pago <Required />
                </Label>
                <MethodSelect
                  id="receive-method"
                  value={methodOf(fullMethod)}
                  onChange={setFullMethod}
                  methods={selectable}
                  invalid={!!shown("method")}
                />
                {shown("method") ? (
                  <p className="text-sm text-destructive">{shown("method")}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Registra un pago de {formatPurchaseMoney(remaining)} con fecha de hoy.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      Pago inicial <span className="font-normal text-muted-foreground">(opcional)</span>
                    </h3>
                    {initial && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setInitial(null)}>
                        Quitar
                      </Button>
                    )}
                  </div>
                  {initial ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="receive-initial-amount">Monto</Label>
                        <NumericFormat
                          id="receive-initial-amount"
                          value={moneyInputValue(initial.amount)}
                          onValueChange={(values: NumberFormatValues) =>
                            setInitial({ ...initial, amount: values.floatValue ?? NaN })
                          }
                          customInput={Input}
                          prefix="$ "
                          {...moneyInputProps}
                          decimalScale={2}
                          placeholder="$ 0"
                          aria-invalid={!!shown("initialAmount")}
                        />
                        {shown("initialAmount") && <p className="text-sm text-destructive">{shown("initialAmount")}</p>}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="receive-initial-method">Medio de pago</Label>
                        <MethodSelect
                          id="receive-initial-method"
                          value={methodOf(initial.methodId)}
                          onChange={(methodId) => setInitial({ ...initial, methodId })}
                          methods={selectable}
                          invalid={!!shown("initialMethod")}
                        />
                        {shown("initialMethod") && <p className="text-sm text-destructive">{shown("initialMethod")}</p>}
                      </div>
                    </div>
                  ) : (
                    <Button type="button" variant="outline" onClick={() => setInitial({ amount: NaN, methodId: "" })}>
                      <IconPlus />
                      Agregar pago inicial
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Checkbox
                    id="receive-plan"
                    checked={planOn}
                    onCheckedChange={(checked) => setPlanOn(checked === true)}
                  />
                  <Label htmlFor="receive-plan" className="font-semibold">
                    Plan de pagos
                  </Label>
                  <span className="text-sm text-muted-foreground">
                    {planOn
                      ? "cubre lo que queda después del pago inicial"
                      : "(opcional) Sin plan suma a lo que debes, pero nunca sale vencida."}
                  </span>
                </div>
                {shown("plan") && <p className="text-sm text-destructive">{shown("plan")}</p>}

                {planOn && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label id="receive-frequency">Frecuencia</Label>
                      <div
                        role="radiogroup"
                        aria-labelledby="receive-frequency"
                        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                      >
                        {FREQUENCIES.map((option) => (
                          <Button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={frequency === option.value}
                            variant={frequency === option.value ? "default" : "outline"}
                            onClick={() => setFrequency(option.value)}
                          >
                            {option.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {!once && (
                        <div className="space-y-2">
                          <Label htmlFor="receive-installment">
                            Valor de la cuota <Required />
                          </Label>
                          <NumericFormat
                            id="receive-installment"
                            value={moneyInputValue(installmentAmount)}
                            onValueChange={(values: NumberFormatValues) =>
                              setInstallmentAmount(values.floatValue ?? NaN)
                            }
                            customInput={Input}
                            prefix="$ "
                            {...moneyInputProps}
                            decimalScale={2}
                            placeholder="$ 0"
                            aria-invalid={!!shown("installmentAmount")}
                          />
                          {shown("installmentAmount") && (
                            <p className="text-sm text-destructive">{shown("installmentAmount")}</p>
                          )}
                        </div>
                      )}
                      <div className="space-y-2">
                        <Label htmlFor="receive-first-date">
                          {once ? "Fecha de pago" : "Primera fecha"} <Required />
                        </Label>
                        <Input
                          id="receive-first-date"
                          type="date"
                          value={firstDate}
                          onChange={(event) => setFirstDate(event.target.value)}
                          aria-invalid={!!shown("firstDate")}
                        />
                        {shown("firstDate") && <p className="text-sm text-destructive">{shown("firstDate")}</p>}
                      </div>
                    </div>
                  </div>
                )}

                {summary && (
                  <div
                    className="grid gap-1 rounded-lg border p-3 text-sm sm:grid-cols-2 sm:gap-4"
                    data-testid="receive-summary"
                  >
                    <p className="font-semibold">{summary.title}</p>
                    {summary.detail && <p className="text-muted-foreground">{summary.detail}</p>}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {showReceipts && (
          <ReceiptField
            tiles={working ? receipts.tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state })) : receipts.tiles}
            hint={mode === "full" ? "Va con el pago de hoy. Sin pago, este campo no aparece." : "Va con el pago inicial. Sin pago, este campo no aparece."}
            error={receipts.error}
            locked={working}
            onAdd={receipts.add}
            onRemove={(tile) => receipts.remove(tile.id)}
          />
        )}

        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <IconAlertCircle className="size-4" />
          <AlertDescription className="text-inherit">
            Esta acción actualizará el inventario de todos los productos incluidos en esta compra. El stock de cada
            producto se incrementará según la cantidad recibida y su costo promedio se recalculará con el costo de esta
            compra.
          </AlertDescription>
        </Alert>
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={working}>
          Cancelar
        </Button>
        <Button onClick={handleReceive} disabled={working}>
          {working ? "Procesando..." : "Confirmar Recepción"}
        </Button>
      </DialogFooter>
    </>
  )
}

function MethodSelect({
  id,
  value,
  onChange,
  methods,
  invalid,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  methods: { id: string; name: string }[]
  invalid: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue placeholder="Escoge el medio de pago" />
      </SelectTrigger>
      <SelectContent>
        {methods.map((method) => (
          <SelectItem key={method.id} value={method.id}>
            {method.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
