"use client"

import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { FREQUENCIES, type PaymentPlanFrequency } from "./payment-plan"
import { day } from "./purchase-days"
import { formatPurchaseMoney } from "./purchase-payments"

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

interface PlanFieldsProps {
  frequency: PaymentPlanFrequency
  onFrequencyChange: (frequency: PaymentPlanFrequency) => void
  installmentAmount: number
  onInstallmentAmountChange: (amount: number) => void
  firstDate: string
  onFirstDateChange: (date: string) => void
  errors: { installmentAmount: string | null; firstDate: string | null }
  preview: { dueDate: string; amount: number }[]
  balance: number
}

export default function PlanFields({
  frequency,
  onFrequencyChange: setFrequency,
  installmentAmount,
  onInstallmentAmountChange: setInstallmentAmount,
  firstDate,
  onFirstDateChange: setFirstDate,
  errors,
  preview,
  balance,
}: PlanFieldsProps) {
  const once = frequency === "ONCE"
  const shown = (field: keyof typeof errors) => errors[field]
  return (
    <>
      <div className="space-y-2">
        <Label id="plan-frequency">Frecuencia</Label>
        <div role="radiogroup" aria-labelledby="plan-frequency" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
        <p className="text-sm text-muted-foreground">
          {once
            ? "Todo el saldo en una fecha."
            : "Quincenal son 15 días. Mensual conserva el día; si el mes no lo tiene, usa el último."}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {!once && (
          <div className="space-y-2">
            <Label htmlFor="plan-installment">
              Valor de la cuota <Required />
            </Label>
            <NumericFormat
              id="plan-installment"
              value={moneyInputValue(installmentAmount)}
              onValueChange={(values: NumberFormatValues) => setInstallmentAmount(values.floatValue ?? NaN)}
              customInput={Input}
              prefix="$ "
              {...moneyInputProps}
              decimalScale={2}
              placeholder="$ 0"
              aria-invalid={!!shown("installmentAmount")}
            />
            {shown("installmentAmount") && <p className="text-sm text-destructive">{shown("installmentAmount")}</p>}
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="plan-first-date">
            {once ? "Fecha de pago" : "Primera fecha"} <Required />
          </Label>
          <Input
            id="plan-first-date"
            type="date"
            value={firstDate}
            onChange={(event) => setFirstDate(event.target.value)}
            aria-invalid={!!shown("firstDate")}
          />
          {shown("firstDate") ? (
            <p className="text-sm text-destructive">{shown("firstDate")}</p>
          ) : (
            !once && <p className="text-sm text-muted-foreground">Puede ser pasada, si el acuerdo ya empezó.</p>
          )}
        </div>
      </div>

      {preview.length > 0 && (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="plan-preview">
          <p className="font-semibold">
            {preview.length} {preview.length === 1 ? "cuota" : "cuotas"} · cubren {formatPurchaseMoney(balance)}
          </p>
          <p className="text-muted-foreground">La última es lo que reste. Los pagos cubren las cuotas en orden.</p>
          <div className="mt-2 max-h-56 overflow-y-auto">
            {preview.map((installment, index) => (
              <div key={index} className="flex justify-between gap-4 border-b px-3 py-2.5 last:border-b-0">
                <span>{day(installment.dueDate)}</span>
                <span className="tabular-nums">{formatPurchaseMoney(installment.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

    </>
  )
}
