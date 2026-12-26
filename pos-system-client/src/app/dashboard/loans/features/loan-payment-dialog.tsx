"use client"

import { useEffect, useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertTriangle, IconInfoCircle, IconRefresh } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  useRecordLoanPayment,
  useUpdateLoanPayment,
  type LoanPaymentView,
  type LoanView,
} from "@/hooks/useLoans"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useLoanReceiptPhotos } from "@/hooks/useReceiptPhotos"
import { failedUploadText, guardOpenChange } from "../../purchases/features/payment-receipts"
import ReceiptField from "../../purchases/features/receipt-field"
import { LOAN_PAYMENT_RECEIPT_HINT } from "./loan-receipts"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { formatLoanMoney } from "./loan-format"
import {
  capitalOf,
  emptyPaymentDraft,
  paymentChanges,
  paymentDraftOf,
  paymentErrors,
  paymentRequest,
  payOffTotal,
  savedPaymentText,
  type PaymentDraft,
} from "./loan-payments"
import { installmentProposal, nextInstallmentProposal } from "./loan-plan-draft"
import { coverFooter, coverLabel, hiddenCoversText, preferredMethod, shownCovers } from "./loan-installments"

export type PaymentDialogMode =
  | { kind: "new" }
  | { kind: "installment" }
  | { kind: "payOff" }
  | { kind: "edit"; payment: LoanPaymentView }

interface LoanPaymentDialogProps {
  loan: LoanView
  mode: PaymentDialogMode | null
  onOpenChange: (open: boolean) => void
}

export default function LoanPaymentDialog({ loan, mode, onOpenChange }: LoanPaymentDialogProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={mode !== null} onOpenChange={guardOpenChange(busy, onOpenChange)}>
      {mode && (
        <PaymentForm
          key={mode.kind === "edit" ? mode.payment.id : mode.kind}
          loan={loan}
          mode={mode}
          onOpenChange={onOpenChange}
          onBusyChange={setBusy}
        />
      )}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

function FieldHint({ error, hint, id }: { error: string | null; hint: string; id: string }) {
  return error ? (
    <p id={id} className="text-sm text-destructive">
      {error}
    </p>
  ) : (
    <p id={id} className="text-sm text-muted-foreground">
      {hint}
    </p>
  )
}

function MoneyInput({
  id,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id: string
  value: number
  onChange: (value: number) => void
  invalid?: boolean
  describedBy?: string
}) {
  return (
    <NumericFormat
      id={id}
      value={moneyInputValue(value)}
      onValueChange={(values: NumberFormatValues) => onChange(values.floatValue ?? NaN)}
      customInput={Input}
      prefix="$ "
      {...moneyInputProps}
      decimalScale={2}
      placeholder="$ 0"
      aria-invalid={invalid}
      aria-describedby={describedBy}
    />
  )
}

interface SavedPayment {
  id: string
  amount: number
  done: string
}

function PaymentForm({
  loan,
  mode,
  onOpenChange,
  onBusyChange,
}: {
  loan: LoanView & { payments?: LoanPaymentView[] }
  mode: PaymentDialogMode
  onOpenChange: (open: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  const today = businessDayKey(new Date())
  const editing = mode.kind === "edit" ? mode.payment : null
  const payOff = mode.kind === "payOff"
  const editingPrepayment = editing?.kind === "PREPAYMENT"
  const plan = mode.kind === "installment" ? loan.plan : null
  const proposalOf = (amount: number) =>
    plan && !Number.isNaN(amount) && amount > 0 ? installmentProposal({ ...loan, plan }, amount, today) : null
  const methods = useActivePaymentMethods()
  const record = useRecordLoanPayment(loan.id)
  const update = useUpdateLoanPayment(loan.id)
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const receipts = useLoanReceiptPhotos()
  const [saved, setSaved] = useState<SavedPayment | null>(null)
  const [recovering, setRecovering] = useState(false)
  const pending = record.isPending || update.isPending || receipts.uploading
  useEffect(() => {
    onBusyChange(pending)
    return () => onBusyChange(false)
  }, [pending, onBusyChange])

  const [draft, setDraft] = useState<PaymentDraft>(() => {
    if (editing) return paymentDraftOf(editing)
    const amount = plan ? nextInstallmentProposal({ ...loan, plan }, today) : null
    if (plan && amount !== null) {
      return { ...emptyPaymentDraft(today), amount, interest: proposalOf(amount)?.interest ?? 0 }
    }
    return { ...emptyPaymentDraft(today), interest: payOff ? NaN : 0 }
  })
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const set = (changes: Partial<PaymentDraft>) => setDraft((current) => ({ ...current, ...changes }))

  const options = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const proposedMethod = plan ? preferredMethod(loan, options) : ""
  const capitalRoom = loan.outstanding + (editing?.capital ?? 0)
  const filled: PaymentDraft = { ...draft, paymentMethodId: draft.paymentMethodId || proposedMethod }
  const effective: PaymentDraft = payOff
    ? { ...filled, amount: payOffTotal(loan.outstanding, draft.interest) }
    : filled
  const errors = paymentErrors(effective, capitalRoom, today)
  const proposal = proposalOf(draft.amount)
  const paysOff = !Number.isNaN(effective.amount) && !Number.isNaN(effective.interest) && Math.round((effective.amount - effective.interest) * 100) >= Math.round(loan.outstanding * 100)
  const interestMissing = payOff && Number.isNaN(draft.interest)
  const valid = Object.values(errors).every((error) => error === null) && !interestMissing
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const selectable =
    editing && !options.some((method) => method.id === editing.paymentMethod.id)
      ? [...options, editing.paymentMethod]
      : options

  const uploadPhotos = async (payment: SavedPayment): Promise<void> => {
    const failed = await receipts.send([{ loanId: loan.id, paymentId: payment.id }])
    if (failed > 0) {
      setRecovering(true)
      return
    }
    toast.success(payment.done)
    onOpenChange(false)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || pending) return
    setServerError(null)
    try {
      if (editing) {
        const changes = paymentChanges(editing, draft)
        if (Object.keys(changes).length === 0) {
          onOpenChange(false)
          return
        }
        const result = await update.mutateAsync({ paymentId: editing.id, changes })
        toast.success(savedPaymentText(result.payment.amount, result.loan, "corregido"))
      } else {
        const result = await record.mutateAsync(paymentRequest(effective, payOff))
        const done = savedPaymentText(result.payment.amount, result.loan)
        if (receipts.count > 0) {
          const payment: SavedPayment = { id: result.payment.id, amount: result.payment.amount, done }
          setSaved(payment)
          await uploadPhotos(payment)
          return
        }
        toast.success(done)
      }
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo guardar el pago")
    }
  }

  const total = effective.amount
  const submitText = pending
    ? "Guardando..."
    : editing
      ? "Guardar cambios"
      : !Number.isNaN(total) && total > 0
        ? `Pagar ${formatLoanMoney(total)}`
        : "Pagar"

  const dateField = (
    <div className="space-y-2">
      <Label htmlFor="loan-payment-date">
        Fecha <Required />
      </Label>
      <Input
        id="loan-payment-date"
        type="date"
        value={draft.paymentDate}
        max={today}
        onChange={(event) => set({ paymentDate: event.target.value })}
        aria-invalid={!!shown("paymentDate")}
        aria-describedby="loan-payment-date-hint"
      />
      {payOff && !shown("paymentDate") ? null : (
        <FieldHint id="loan-payment-date-hint" error={shown("paymentDate")} hint="Puede ser pasada, nunca futura." />
      )}
    </div>
  )

  const methodField = (
    <div className="space-y-2">
      <Label htmlFor="loan-payment-method">
        Medio de pago <Required />
      </Label>
      <Select value={effective.paymentMethodId} onValueChange={(paymentMethodId) => set({ paymentMethodId })}>
        <SelectTrigger id="loan-payment-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
          <SelectValue placeholder="Escoge el medio de pago" />
        </SelectTrigger>
        <SelectContent>
          {selectable.map((method) => (
            <SelectItem key={method.id} value={method.id}>
              {method.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {shown("paymentMethodId") && <p className="text-sm text-destructive">{shown("paymentMethodId")}</p>}
    </div>
  )

  const notesField = (
    <div className="space-y-2">
      <Label htmlFor="loan-payment-notes">
        Nota <span className="font-normal text-muted-foreground">(opcional)</span>
      </Label>
      <Input
        id="loan-payment-notes"
        value={draft.notes}
        maxLength={500}
        onChange={(event) => set({ notes: event.target.value })}
      />
    </div>
  )

  if (saved) {
    return (
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pago registrado</DialogTitle>
          <DialogDescription>
            {loan.lender} · {formatLoanMoney(saved.amount)}
          </DialogDescription>
        </DialogHeader>
        {recovering && !receipts.uploading && (
          <Alert variant="destructive" role="alert">
            <IconAlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>
              <p>
                <strong>{failedUploadText(receipts.failed)}</strong> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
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

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>
            {payOff ? "Pagar todo" : editingPrepayment ? "Corregir abono" : editing ? "Corregir pago" : plan ? "Pagar cuota" : "Registrar pago"}
          </DialogTitle>
          <DialogDescription>
            {payOff
              ? `${loan.lender} · cierra el préstamo`
              : `${loan.lender} · capital que debes ${formatLoanMoney(loan.outstanding)}`}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        {payOff ? (
          <>
            <div className="rounded-lg border bg-muted/40 px-4 py-3">
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="text-muted-foreground">Capital que debes</span>
                <span className="font-semibold tabular-nums" data-testid="loan-payoff-outstanding">
                  {formatLoanMoney(loan.outstanding)}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loan-payoff-interest">
                Intereses y otros cobros <Required />
              </Label>
              <MoneyInput
                id="loan-payoff-interest"
                value={draft.interest}
                onChange={(interest) => set({ interest })}
                invalid={submitted && interestMissing}
                describedBy="loan-payoff-interest-hint"
              />
              <FieldHint
                id="loan-payoff-interest-hint"
                error={submitted && interestMissing ? "Escribe lo que te cobren al cerrar, o $ 0" : null}
                hint="Lo que te cobre al cerrar. Si no te cobra intereses, deja $ 0."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {dateField}
              {methodField}
            </div>
            {notesField}
            <div className="flex items-baseline justify-between gap-4 border-t pt-4">
              <span className="font-semibold">Pagas en total</span>
              <span className="text-lg font-bold tabular-nums" data-testid="loan-payoff-total">
                {formatLoanMoney(Number.isNaN(total) ? loan.outstanding : total)}
              </span>
            </div>
            {shown("amount") && <p className="text-sm text-destructive">{shown("amount")}</p>}
            <p className="text-sm text-muted-foreground">El préstamo queda pagado y pasa a «Pagados».</p>
          </>
        ) : editingPrepayment && editing ? (
          <>
            <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-muted-foreground">Abono a capital</span>
                <span className="font-semibold tabular-nums">{formatLoanMoney(editing.amount)}</span>
              </div>
              <p className="mt-1 text-muted-foreground">El monto no se corrige: bórralo y anótalo otra vez.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {dateField}
              {methodField}
            </div>
            {notesField}
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="loan-payment-amount">
                  Monto <Required />
                </Label>
                <MoneyInput
                  id="loan-payment-amount"
                  value={draft.amount}
                  onChange={(amount) =>
                    set(plan ? { amount, interest: proposalOf(amount)?.interest ?? 0 } : { amount })
                  }
                  invalid={!!shown("amount")}
                  describedBy="loan-payment-amount-hint"
                />
                {shown("amount") && (
                  <p id="loan-payment-amount-hint" className="text-sm text-destructive">
                    {shown("amount")}
                  </p>
                )}
              </div>
              {dateField}
            </div>
            {methodField}
            {plan && proposal && proposal.covers.length > 0 && !errors.amount && (
              <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm" data-testid="loan-payment-covers">
                <p className="border-b pb-2 font-semibold">Cubre</p>
                <ul>
                  {shownCovers(proposal.covers).map((cover) => (
                    <li key={cover.number} className="flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0">
                      <span className="text-muted-foreground">{coverLabel(cover, today, proposal.covers.length)}</span>
                      <span className="tabular-nums">{formatLoanMoney(cover.covered)}</span>
                    </li>
                  ))}
                </ul>
                {hiddenCoversText(proposal.covers) && (
                  <p className="border-t py-2 text-muted-foreground">{hiddenCoversText(proposal.covers)}</p>
                )}
                {coverFooter(proposal.covers, plan.overdue, paysOff) && (
                  <p className="pt-2 text-muted-foreground">{coverFooter(proposal.covers, plan.overdue, paysOff)}</p>
                )}
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="loan-payment-capital">Capital</Label>
                <MoneyInput
                  id="loan-payment-capital"
                  value={Number.isNaN(draft.amount) ? NaN : capitalOf(draft)}
                  onChange={(capital) => {
                    if (Number.isNaN(draft.amount) || Number.isNaN(capital)) return
                    set({ interest: Math.round((draft.amount - capital) * 100) / 100 })
                  }}
                  describedBy="loan-payment-capital-hint"
                />
                <p id="loan-payment-capital-hint" className="text-sm text-muted-foreground">
                  {plan ? "Propuesto según el plan." : "Lo que baja el capital: el monto menos los intereses."}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="loan-payment-interest">Intereses y otros cobros</Label>
                <MoneyInput
                  id="loan-payment-interest"
                  value={draft.interest}
                  onChange={(interest) => set({ interest: Number.isNaN(interest) ? 0 : interest })}
                  invalid={!!shown("interest")}
                  describedBy="loan-payment-interest-hint"
                />
                <FieldHint
                  id="loan-payment-interest-hint"
                  error={shown("interest")}
                  hint="Mora o seguro van aquí. Cámbialo según el extracto."
                />
              </div>
            </div>
            {notesField}
          </>
        )}

        {receiptsEnabled && !editing && (
          <ReceiptField
            tiles={
              pending
                ? receipts.tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state }))
                : receipts.tiles
            }
            title="Foto del recibo"
            altPrefix="Recibo del pago"
            hint={LOAN_PAYMENT_RECEIPT_HINT}
            error={receipts.error}
            locked={pending}
            onAdd={receipts.add}
            onRemove={(tile) => receipts.remove(tile.id)}
          />
        )}

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un{" "}
            <strong>Retiro</strong> en el turno.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending} data-testid="loan-payment-submit">
            {submitText}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
