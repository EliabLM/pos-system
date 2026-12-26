"use client"

import { useEffect, useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertTriangle, IconInfoCircle, IconRefresh } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useRecordLoanDiscount, useRecordLoanPrepayment, type LoanView } from "@/hooks/useLoans"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useLoanReceiptPhotos } from "@/hooks/useReceiptPhotos"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { failedUploadText, guardOpenChange } from "../../purchases/features/payment-receipts"
import ReceiptField from "../../purchases/features/receipt-field"
import {
  adjustmentErrors,
  adjustmentRequest,
  emptyAdjustmentDraft,
  leftAfter,
  remainingPlanDraft,
  type AdjustmentDraft,
  type AdjustmentKind,
} from "./loan-adjustments"
import { formatLoanMoney } from "./loan-format"
import { preferredMethod } from "./loan-installments"
import { NO_PLAN_ERRORS, planDraftErrors, planRequest, type PlanDraft } from "./loan-plan-draft"
import LoanPlanFields from "./loan-plan-fields"
import { LOAN_PAYMENT_RECEIPT_HINT } from "./loan-receipts"

interface LoanAdjustmentDialogProps {
  loan: LoanView
  kind: AdjustmentKind | null
  onOpenChange: (open: boolean) => void
}

export default function LoanAdjustmentDialog({ loan, kind, onOpenChange }: LoanAdjustmentDialogProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={kind !== null} onOpenChange={guardOpenChange(busy, onOpenChange)}>
      {kind && <AdjustmentForm key={kind} loan={loan} kind={kind} onOpenChange={onOpenChange} onBusyChange={setBusy} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const overdueCount = (loan: LoanView): number => {
  const plan = loan.plan
  if (!plan || plan.overdue <= 0 || plan.installmentAmount <= 0) return 0
  return Math.ceil(Math.round(plan.overdue * 100) / Math.round(plan.installmentAmount * 100))
}

function planIntro(loan: LoanView, left: number): string {
  const owed = `Quedas debiendo ${formatLoanMoney(left)} de capital.`
  const overdue = overdueCount(loan)
  if (overdue === 0) return `Reemplaza las cuotas sin pagar. ${owed} La primera fecha propuesta es la cuota sin pagar más vieja.`
  const these = overdue === 1 ? "La vencida sigue" : `Las ${overdue} vencidas siguen`
  return `Reemplaza las cuotas sin pagar. ${owed} ${these}: la primera fecha propuesta es la más vieja sin pagar.`
}

interface Saved {
  id: string
  done: string
}

function AdjustmentForm({
  loan,
  kind,
  onOpenChange,
  onBusyChange,
}: {
  loan: LoanView
  kind: AdjustmentKind
  onOpenChange: (open: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  const today = businessDayKey(new Date())
  const prepayment = kind === "prepayment"
  const methods = useActivePaymentMethods()
  const prepay = useRecordLoanPrepayment(loan.id)
  const discount = useRecordLoanDiscount(loan.id)
  const receiptsEnabled = usePaymentReceiptsEnabled() && prepayment
  const receipts = useLoanReceiptPhotos()
  const [saved, setSaved] = useState<Saved | null>(null)
  const [recovering, setRecovering] = useState(false)
  const pending = prepay.isPending || discount.isPending || receipts.uploading
  useEffect(() => {
    onBusyChange(pending)
    return () => onBusyChange(false)
  }, [pending, onBusyChange])

  const [draft, setDraft] = useState<AdjustmentDraft>(() => emptyAdjustmentDraft(today))
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(() =>
    loan.plan ? remainingPlanDraft({ plan: loan.plan }, loan.outstanding, today) : null,
  )
  const [planTouched, setPlanTouched] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const set = (changes: Partial<AdjustmentDraft>) => setDraft((current) => ({ ...current, ...changes }))

  const options = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const filled: AdjustmentDraft = {
    ...draft,
    paymentMethodId: draft.paymentMethodId || (prepayment ? preferredMethod(loan, options) : ""),
  }
  const left = leftAfter(loan.outstanding, draft.amount)
  const asksPlan = loan.plan !== null && left > 0
  const errors = adjustmentErrors(filled, kind, loan.outstanding, today)
  const planErrors = asksPlan && planDraft ? planDraftErrors(planDraft, left, loan.loanDate) : NO_PLAN_ERRORS
  const valid = [...Object.values(errors), ...Object.values(planErrors)].every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)
  const below = planErrors.installments?.startsWith("Con estas cuotas") ? planErrors.installments : null
  const visiblePlanErrors = submitted ? planErrors : { ...NO_PLAN_ERRORS, installments: below }

  const changeAmount = (amount: number) => {
    set({ amount })
    if (loan.plan && !planTouched) setPlanDraft(remainingPlanDraft({ plan: loan.plan }, leftAfter(loan.outstanding, amount), today))
  }

  const finish = (done: string) => {
    toast.success(done)
    onOpenChange(false)
  }

  const uploadPhotos = async (payment: Saved): Promise<void> => {
    const failed = await receipts.send([{ loanId: loan.id, paymentId: payment.id }])
    if (failed > 0) {
      setRecovering(true)
      return
    }
    finish(payment.done)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || pending) return
    setServerError(null)
    const plan = asksPlan && planDraft ? planRequest(planDraft) : null
    try {
      if (prepayment) {
        const result = await prepay.mutateAsync(adjustmentRequest(filled, "prepayment", plan))
        const done = doneText("Abono", result.payment.amount, result.loan)
        if (receiptsEnabled && receipts.count > 0) {
          const payment = { id: result.payment.id, done }
          setSaved(payment)
          await uploadPhotos(payment)
          return
        }
        finish(done)
        return
      }
      const result = await discount.mutateAsync(adjustmentRequest(filled, "discount", plan))
      finish(doneText("Rebaja", result.discount.amount, result.loan))
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo guardar")
    }
  }

  if (saved) {
    return (
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Abono registrado</DialogTitle>
          <DialogDescription>{saved.done}</DialogDescription>
        </DialogHeader>
        {recovering && !receipts.uploading && (
          <Alert variant="destructive" role="alert">
            <IconAlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>
              <p>
                <strong>{failedUploadText(receipts.failed)}</strong> Revisa tu conexión y reintenta solo la foto; el abono no se repite.
              </p>
            </AlertDescription>
          </Alert>
        )}
        <ReceiptField tiles={receipts.tiles} title="Foto del recibo" hint={LOAN_PAYMENT_RECEIPT_HINT} locked />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={receipts.uploading} onClick={() => onOpenChange(false)}>
            Cerrar sin la foto
          </Button>
          <Button type="button" disabled={receipts.uploading} onClick={() => void uploadPhotos(saved)}>
            <IconRefresh className="h-4 w-4" aria-hidden="true" />
            {receipts.uploading ? "Subiendo la foto..." : "Reintentar la foto"}
          </Button>
        </DialogFooter>
      </DialogContent>
    )
  }

  const amountValid = !Number.isNaN(draft.amount) && draft.amount > 0
  const submitText = pending
    ? "Guardando..."
    : prepayment
      ? amountValid
        ? `Abonar ${formatLoanMoney(draft.amount)}`
        : "Abonar"
      : "Registrar rebaja"

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>{prepayment ? "Abonar a capital" : "Registrar rebaja"}</DialogTitle>
          <DialogDescription>
            {loan.lender} · capital que debes {formatLoanMoney(loan.outstanding)}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="loan-adjustment-amount">
              {prepayment ? "Monto del abono" : "Monto"} <Required />
            </Label>
            <NumericFormat
              id="loan-adjustment-amount"
              value={moneyInputValue(draft.amount)}
              onValueChange={(values: NumberFormatValues) => changeAmount(values.floatValue ?? NaN)}
              customInput={Input}
              prefix="$ "
              {...moneyInputProps}
              decimalScale={2}
              placeholder="$ 0"
              aria-invalid={!!shown("amount")}
              aria-describedby="loan-adjustment-amount-hint"
            />
            <p
              id="loan-adjustment-amount-hint"
              className={shown("amount") ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
            >
              {shown("amount") ??
                `${prepayment ? "Todo va a capital." : "Baja el capital."} Máximo ${formatLoanMoney(loan.outstanding)}.`}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="loan-adjustment-date">
              Fecha <Required />
            </Label>
            <Input
              id="loan-adjustment-date"
              type="date"
              value={draft.paymentDate}
              max={today}
              onChange={(event) => set({ paymentDate: event.target.value })}
              aria-invalid={!!shown("paymentDate")}
            />
            {shown("paymentDate") && <p className="text-sm text-destructive">{shown("paymentDate")}</p>}
          </div>
        </div>

        {prepayment ? (
          <div className="space-y-2">
            <Label htmlFor="loan-adjustment-method">
              Medio de pago <Required />
            </Label>
            <Select value={filled.paymentMethodId} onValueChange={(paymentMethodId) => set({ paymentMethodId })}>
              <SelectTrigger id="loan-adjustment-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
                <SelectValue placeholder="Escoge el medio de pago" />
              </SelectTrigger>
              <SelectContent>
                {options.map((method) => (
                  <SelectItem key={method.id} value={method.id}>
                    {method.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {shown("paymentMethodId") && <p className="text-sm text-destructive">{shown("paymentMethodId")}</p>}
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="loan-adjustment-reason">
                Motivo <Required />
              </Label>
              <Input
                id="loan-adjustment-reason"
                value={draft.reason}
                maxLength={500}
                placeholder="Ej.: me perdonó una parte por pagar puntual"
                onChange={(event) => set({ reason: event.target.value })}
                aria-invalid={!!shown("reason")}
              />
              {shown("reason") && <p className="text-sm text-destructive">{shown("reason")}</p>}
            </div>
            <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
              <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>No es un pago: no sale plata y no cuenta como ganancia. Queda en la Bitácora.</p>
            </div>
          </>
        )}

        {asksPlan && planDraft && (
          <section className="space-y-3 border-t pt-4" data-testid="loan-adjustment-plan">
            <div>
              <h3 className="font-semibold">{prepayment ? "Plan después del abono" : "Plan después de la rebaja"}</h3>
              <p className="text-sm text-muted-foreground">{planIntro(loan, left)}</p>
            </div>
            <LoanPlanFields
              draft={planDraft}
              onChange={(next) => {
                setPlanTouched(true)
                setPlanDraft(next)
              }}
              principal={left}
              loanDate={loan.loanDate}
              errors={visiblePlanErrors}
              withChoice={false}
            />
            <p className="text-xs text-muted-foreground">Los pagos anteriores quedan con el plan anterior.</p>
          </section>
        )}

        {loan.plan && amountValid && left === 0 && (
          <p className="text-sm text-muted-foreground">El capital queda en cero: el préstamo pasa a «Pagados» y no lleva plan.</p>
        )}

        {receiptsEnabled && (
          <ReceiptField
            tiles={
              pending
                ? receipts.tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state }))
                : receipts.tiles
            }
            title="Foto del recibo"
            altPrefix="Recibo del abono"
            hint={LOAN_PAYMENT_RECEIPT_HINT}
            error={receipts.error}
            locked={pending}
            onAdd={receipts.add}
            onRemove={(tile) => receipts.remove(tile.id)}
          />
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending} data-testid="loan-adjustment-submit">
            {submitText}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

function doneText(what: "Abono" | "Rebaja", amount: number, loan: LoanView): string {
  const saved = `${what} de ${formatLoanMoney(amount)} guardad${what === "Abono" ? "o" : "a"}.`
  return loan.status === "PAID"
    ? `${saved} El préstamo quedó pagado.`
    : `${saved} Debes ${formatLoanMoney(loan.outstanding)} de capital.`
}
