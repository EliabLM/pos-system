"use client"

import type { ReactNode } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { cn } from "@/lib/utils"
import { formatLoanMoney } from "./loan-format"
import {
  FREQUENCY_HINTS,
  differsFromRate,
  PLAN_FREQUENCIES,
  planPreview,
  planSummaryText,
  rateHint,
  RATE_INPUT_PROPS,
  withFrequency,
  withKind,
  withMonthlyRate,
  withRateInstallment,
  withSuggestedInstallment,
  type PlanDraft,
  type PlanDraftErrors,
} from "./loan-plan-draft"

export function PlanChoice({
  checked,
  title,
  hint,
  onSelect,
  testId,
}: {
  checked: boolean
  title: string
  hint: string
  onSelect: () => void
  testId: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      data-testid={testId}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
        checked ? "border-green-500 bg-green-50 dark:border-green-500/60 dark:bg-green-500/10" : "hover:bg-muted/50",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
          checked ? "border-green-600" : "border-muted-foreground",
        )}
        aria-hidden="true"
      >
        {checked && <span className="size-2 rounded-full bg-green-600" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  )
}

function Hint({ error, children }: { error: string | null; children?: ReactNode }) {
  if (error) return <p className="text-sm text-destructive">{error}</p>
  return children ? <p className="text-xs text-muted-foreground">{children}</p> : null
}

interface LoanPlanFieldsProps {
  draft: PlanDraft
  onChange: (draft: PlanDraft) => void
  principal: number
  loanDate: string
  errors: PlanDraftErrors
  withChoice: boolean
}

export default function LoanPlanFields({ draft, onChange, principal, loanDate, errors, withChoice }: LoanPlanFieldsProps) {
  const update = (changes: Partial<PlanDraft>) => onChange(withSuggestedInstallment({ ...draft, ...changes }, principal))
  const preview = planPreview(draft, principal)
  const manualAmount = differsFromRate(draft, principal)
  const summary = planSummaryText(draft, principal)
  const below = errors.installments?.startsWith("Con estas cuotas devuelves menos")
  const validPrincipal = !Number.isNaN(principal) && principal > 0
  const interestOnly = draft.kind === "INTEREST_ONLY"

  return (
    <div className="space-y-4">
      {withChoice ? (
        <div role="radiogroup" aria-label="Plan de cuotas" className="grid gap-3 sm:grid-cols-3">
          <PlanChoice
            testId="loan-plan-equal"
            checked={draft.enabled && !interestOnly}
            title="Cuotas iguales"
            hint="Mismo valor cada vez."
            onSelect={() => onChange(withKind({ ...draft, enabled: true }, "EQUAL", principal))}
          />
          <PlanChoice
            testId="loan-plan-interest-only"
            checked={draft.enabled && interestOnly}
            title="Solo intereses"
            hint="El capital completo al final."
            onSelect={() => onChange(withKind({ ...draft, enabled: true }, "INTEREST_ONLY", principal))}
          />
          <PlanChoice
            testId="loan-plan-none"
            checked={!draft.enabled}
            title="Sin plan"
            hint="Pagas cuando puedas. Nunca sale vencido."
            onSelect={() => onChange({ ...draft, enabled: false })}
          />
        </div>
      ) : (
        <div role="radiogroup" aria-label="Tipo de plan" className="grid gap-3 sm:grid-cols-2">
          <PlanChoice
            testId="loan-plan-equal"
            checked={!interestOnly}
            title="Cuotas iguales"
            hint="Mismo valor cada vez."
            onSelect={() => onChange(withKind(draft, "EQUAL", principal))}
          />
          <PlanChoice
            testId="loan-plan-interest-only"
            checked={interestOnly}
            title="Solo intereses"
            hint="El capital completo al final."
            onSelect={() => onChange(withKind(draft, "INTEREST_ONLY", principal))}
          />
        </div>
      )}

      {!draft.enabled ? (
        <div className="rounded-lg border bg-muted/40 p-4">
          <p className="text-lg font-bold" data-testid="loan-owed">
            Debes {formatLoanMoney(validPrincipal ? principal : 0)}
          </p>
          <p className="text-sm text-muted-foreground">Sin intereses y sin fechas.</p>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium" id="loan-plan-frequency-label">
              Frecuencia
            </p>
            <div role="radiogroup" aria-labelledby="loan-plan-frequency-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PLAN_FREQUENCIES.map((option) => {
                const active = draft.frequency === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`loan-plan-frequency-${option.value}`}
                    onClick={() => onChange(withSuggestedInstallment(withFrequency(draft, option.value, loanDate), principal))}
                    className={cn(
                      "h-9 rounded-md border text-sm font-medium transition-colors",
                      active ? "border-green-600 bg-green-600 text-white" : "hover:bg-muted/60",
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">{FREQUENCY_HINTS[draft.frequency]}</p>
          </div>

          {interestOnly ? (
            <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="loan-plan-amount">
                Intereses por cuota <span className="text-destructive">*</span>
              </Label>
              <NumericFormat
                id="loan-plan-amount"
                value={moneyInputValue(draft.installmentAmount)}
                onValueChange={(values: NumberFormatValues, source) => {
                  if (source.source !== "event") return
                  onChange({ ...draft, installmentAmount: values.floatValue ?? NaN, amountTouched: true })
                }}
                customInput={Input}
                prefix="$ "
                {...moneyInputProps}
                decimalScale={2}
                placeholder="$ 0"
                aria-invalid={!!errors.installmentAmount}
              />
              <Hint error={errors.installmentAmount}>
                {rateHint(draft, principal)}
                {manualAmount && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-2"
                      data-testid="loan-plan-use-rate"
                      onClick={() => onChange(withRateInstallment(draft, principal))}
                    >
                      Usarla
                    </button>
                  </>
                )}
              </Hint>
            </div>

              <div className="space-y-2">
                <Label htmlFor="loan-plan-first-date">
                  Primera fecha <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="loan-plan-first-date"
                  type="date"
                  value={draft.firstDate}
                  min={loanDate || undefined}
                  aria-invalid={!!errors.firstDate}
                  onChange={(event) => onChange({ ...draft, firstDate: event.target.value })}
                />
                <Hint error={errors.firstDate} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="loan-plan-final-date">
                  Fecha final <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="loan-plan-final-date"
                  type="date"
                  value={draft.finalDate}
                  min={draft.firstDate || loanDate || undefined}
                  aria-invalid={!!errors.finalDate}
                  onChange={(event) => onChange({ ...draft, finalDate: event.target.value })}
                />
                <Hint error={errors.finalDate}>Ese día pagas también el capital.</Hint>
              </div>
            <div className="space-y-2">
              <Label htmlFor="loan-plan-rate">
                Tasa mensual <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <NumericFormat
                id="loan-plan-rate"
                {...RATE_INPUT_PROPS}
                value={Number.isNaN(draft.monthlyRate) ? "" : draft.monthlyRate}
                onValueChange={(values: NumberFormatValues) =>
                  onChange(withMonthlyRate(draft, values.floatValue ?? NaN, principal))
                }
                customInput={Input}
                placeholder="—"
                aria-invalid={!!errors.monthlyRate}
              />
              <Hint error={errors.monthlyRate}>{interestOnly ? "Calcula los intereses. Es solo un dato." : "Calcula la cuota. Es solo un dato."}</Hint>
            </div>

            </div>
          ) : (
            <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="loan-plan-installments">
                Número de cuotas <span className="text-destructive">*</span>
              </Label>
              <NumericFormat
                id="loan-plan-installments"
                value={Number.isNaN(draft.installments) ? "" : draft.installments}
                onValueChange={(values: NumberFormatValues) => update({ installments: values.floatValue ?? NaN })}
                customInput={Input}
                decimalScale={0}
                allowNegative={false}
                inputMode="numeric"
                placeholder="12"
                aria-invalid={!!errors.installments}
              />
              <Hint error={errors.installments} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="loan-plan-rate">
                Tasa mensual <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <NumericFormat
                id="loan-plan-rate"
                {...RATE_INPUT_PROPS}
                value={Number.isNaN(draft.monthlyRate) ? "" : draft.monthlyRate}
                onValueChange={(values: NumberFormatValues) =>
                  onChange(withMonthlyRate(draft, values.floatValue ?? NaN, principal))
                }
                customInput={Input}
                placeholder="—"
                aria-invalid={!!errors.monthlyRate}
              />
              <Hint error={errors.monthlyRate}>{interestOnly ? "Calcula los intereses. Es solo un dato." : "Calcula la cuota. Es solo un dato."}</Hint>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loan-plan-amount">
                Valor de la cuota <span className="text-destructive">*</span>
              </Label>
              <NumericFormat
                id="loan-plan-amount"
                value={moneyInputValue(draft.installmentAmount)}
                onValueChange={(values: NumberFormatValues, source) => {
                  if (source.source !== "event") return
                  onChange({ ...draft, installmentAmount: values.floatValue ?? NaN, amountTouched: true })
                }}
                customInput={Input}
                prefix="$ "
                {...moneyInputProps}
                decimalScale={2}
                placeholder="$ 0"
                aria-invalid={!!errors.installmentAmount}
              />
              <Hint error={errors.installmentAmount}>
                {rateHint(draft, principal)}
                {manualAmount && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-2"
                      data-testid="loan-plan-use-rate"
                      onClick={() => onChange(withRateInstallment(draft, principal))}
                    >
                      Usarla
                    </button>
                  </>
                )}
              </Hint>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="loan-plan-first-date">
              Primera fecha <span className="text-destructive">*</span>
            </Label>
            <Input
              id="loan-plan-first-date"
              type="date"
              value={draft.firstDate}
              min={loanDate || undefined}
              aria-invalid={!!errors.firstDate}
              onChange={(event) => onChange({ ...draft, firstDate: event.target.value })}
            />
            <Hint error={errors.firstDate} />
          </div>

            </>
          )}

          {preview && (
            <div
              data-testid="loan-plan-preview"
              className={cn("rounded-lg border p-4", below ? "border-destructive bg-destructive/5" : "bg-muted/40")}
            >
              <p className={cn("text-lg font-bold", below && "text-destructive")}>
                Devuelves {formatLoanMoney(preview.total)}
              </p>
              <p className="text-sm text-muted-foreground">
                {below
                  ? `Es menos que el capital de ${formatLoanMoney(principal)}. Revisa el número de cuotas o el valor.`
                  : summary}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
