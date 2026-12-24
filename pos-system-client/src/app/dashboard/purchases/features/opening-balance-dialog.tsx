"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconInfoCircle } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { useCreateOpeningBalance, useUpdateOpeningBalance, type PurchaseDetail } from "@/hooks/usePurchases"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { changedOpeningBalance, openingBalanceErrors } from "./opening-balance"
import { planErrors, planPreview, type PaymentPlanFrequency } from "./payment-plan"
import PlanFields from "./plan-fields"
import { formatPurchaseMoney } from "./purchase-payments"

type OpeningBalanceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (balance: PurchaseDetail) => void
} & ({ supplier: { id: string; name: string }; balance?: undefined } | { balance: PurchaseDetail; supplier?: undefined })

export default function OpeningBalanceDialog(props: OpeningBalanceDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && (props.balance ? <EditForm {...props} balance={props.balance} /> : <CreateForm {...props} />)}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

interface FieldsProps {
  amount: number
  onAmountChange: (amount: number) => void
  date: string
  onDateChange: (date: string) => void
  notes: string
  onNotesChange: (notes: string) => void
  errors: { amount: string | null; date: string | null }
  today: string
  amountHint: string
}

function BalanceFields({ amount, onAmountChange, date, onDateChange, notes, onNotesChange, errors, today, amountHint }: FieldsProps) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="opening-balance-amount">
            Monto <Required />
          </Label>
          <NumericFormat
            id="opening-balance-amount"
            value={moneyInputValue(amount)}
            onValueChange={(values: NumberFormatValues) => onAmountChange(values.floatValue ?? NaN)}
            customInput={Input}
            prefix="$ "
            {...moneyInputProps}
            decimalScale={2}
            placeholder="$ 0"
            aria-invalid={!!errors.amount}
          />
          {errors.amount ? (
            <p className="text-sm text-destructive">{errors.amount}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{amountHint}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="opening-balance-date">
            Fecha <Required />
          </Label>
          <Input
            id="opening-balance-date"
            type="date"
            value={date}
            max={today}
            onChange={(event) => onDateChange(event.target.value)}
            aria-invalid={!!errors.date}
          />
          {errors.date ? (
            <p className="text-sm text-destructive">{errors.date}</p>
          ) : (
            <p className="text-sm text-muted-foreground">La de la factura o la deuda.</p>
          )}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="opening-balance-notes">Nota (opcional)</Label>
        <Input id="opening-balance-notes" value={notes} maxLength={500} onChange={(event) => onNotesChange(event.target.value)} />
      </div>
    </>
  )
}

function CreateForm({
  supplier,
  onOpenChange,
  onCreated,
}: {
  supplier: { id: string; name: string }
  onOpenChange: (open: boolean) => void
  onCreated?: (balance: PurchaseDetail) => void
}) {
  const today = businessDayKey(new Date())
  const create = useCreateOpeningBalance()
  const [amount, setAmount] = useState<number>(NaN)
  const [date, setDate] = useState(today)
  const [notes, setNotes] = useState("")
  const [withPlan, setWithPlan] = useState(false)
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>("WEEKLY")
  const [installmentAmount, setInstallmentAmount] = useState<number>(NaN)
  const [firstDate, setFirstDate] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const once = frequency === "ONCE"
  const errors = openingBalanceErrors({ amount, date }, today)
  const balance = Number.isNaN(amount) ? 0 : amount
  const plan = { frequency, installmentAmount: once ? null : installmentAmount, firstDate }
  const planProblems = withPlan ? planErrors(plan, balance) : { installmentAmount: null, firstDate: null }
  const valid = [...Object.values(errors), ...Object.values(planProblems)].every((error) => error === null)
  const shown = <T extends Record<string, string | null>>(found: T): T =>
    (submitted ? found : Object.fromEntries(Object.keys(found).map((key) => [key, null]))) as T

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || create.isPending) return
    setServerError(null)
    try {
      const created = await create.mutateAsync({
        supplierId: supplier.id,
        amount,
        date,
        notes: notes.trim() || null,
        ...(withPlan ? { plan: { frequency, firstDate, ...(once ? {} : { installmentAmount }) } } : {}),
      })
      toast.success(`Saldo inicial anotado: suma ${formatPurchaseMoney(created.balance)} a lo que debes.`)
      onOpenChange(false)
      onCreated?.(created)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo anotar el saldo inicial")
    }
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Anotar saldo inicial</DialogTitle>
          <DialogDescription>Una deuda con {supplier.name} que no está en POS Ágil.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <BalanceFields
          amount={amount}
          onAmountChange={setAmount}
          date={date}
          onDateChange={setDate}
          notes={notes}
          onNotesChange={setNotes}
          errors={shown(errors)}
          today={today}
          amountHint="Lo que le debías en esa fecha."
        />

        <div className="flex items-center gap-2">
          <Checkbox id="opening-balance-plan" checked={withPlan} onCheckedChange={(checked) => setWithPlan(checked === true)} />
          <Label htmlFor="opening-balance-plan" className="font-normal">
            Definir un plan de pagos ahora <span className="text-muted-foreground">(opcional)</span>
          </Label>
        </div>

        {withPlan && (
          <div className="space-y-4 rounded-lg border p-3">
            <PlanFields
              frequency={frequency}
              onFrequencyChange={setFrequency}
              installmentAmount={installmentAmount}
              onInstallmentAmountChange={setInstallmentAmount}
              firstDate={firstDate}
              onFirstDateChange={setFirstDate}
              errors={shown(planProblems)}
              preview={errors.amount === null ? planPreview(plan, balance) : []}
              balance={balance}
            />
          </div>
        )}

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            No mueve el stock ni el costo promedio. ¿Ya le pagaste una parte? Anota el saldo por el total y después los
            pagos con su fecha real, o anótalo solo por lo que falta.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Guardando..." : "Guardar"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

function EditForm({ balance, onOpenChange }: { balance: PurchaseDetail; onOpenChange: (open: boolean) => void }) {
  const today = businessDayKey(new Date())
  const update = useUpdateOpeningBalance(balance.id)
  const [amount, setAmount] = useState<number>(balance.total)
  const [date, setDate] = useState(balance.balanceDate ?? today)
  const [notes, setNotes] = useState(balance.notes ?? "")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const errors = openingBalanceErrors({ amount, date }, today, balance.paid)
  const valid = Object.values(errors).every((error) => error === null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || update.isPending) return
    const changes = changedOpeningBalance(balance, { amount, date, notes })
    if (Object.keys(changes).length === 0) {
      onOpenChange(false)
      return
    }
    setServerError(null)
    try {
      const updated = await update.mutateAsync(changes)
      toast.success(`Saldo inicial actualizado. Saldo: ${formatPurchaseMoney(updated.balance)}.`)
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo actualizar el saldo inicial")
    }
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Editar saldo inicial</DialogTitle>
          <DialogDescription>Una deuda con {balance.supplier.name} que no está en POS Ágil.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <BalanceFields
          amount={amount}
          onAmountChange={setAmount}
          date={date}
          onDateChange={setDate}
          notes={notes}
          onNotesChange={setNotes}
          errors={submitted ? errors : { amount: null, date: null }}
          today={today}
          amountHint={balance.paid > 0 ? `Ya pagado: ${formatPurchaseMoney(balance.paid)}. No puede bajar de ahí.` : "Lo que le debías en esa fecha."}
        />

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? "Guardando..." : "Guardar"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
