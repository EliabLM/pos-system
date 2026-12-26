"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconArrowLeft, IconInfoCircle, IconPlus, IconSearch, IconX } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useLoanReceiptPhotos } from "@/hooks/useReceiptPhotos"
import { failedUploadText } from "../../purchases/features/payment-receipts"
import ReceiptField from "../../purchases/features/receipt-field"
import { LOAN_RECEIPT_HINT } from "./loan-receipts"
import { useLenderSuggestions, useRecordLoan, useUpdateLoan, type LoanView } from "@/hooks/useLoans"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { cn } from "@/lib/utils"
import {
  deductedText,
  emptyLoanDraft,
  loanDraftErrors,
  loanRequest,
  moveActiveOption,
  openLoanEdit,
  type LoanDraft,
} from "./loan-format"
import LoanPlanFields from "./loan-plan-fields"
import { emptyPlanDraft, liveFinalDateError, planDraftErrors, planRequest, withLoanDate, withSuggestedInstallment, type PlanDraft } from "./loan-plan-draft"

function FieldError({ message }: { message: string | null }) {
  return message ? <p className="text-sm text-destructive">{message}</p> : null
}

function Choice({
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

function LenderField({
  value,
  onChange,
  error,
}: {
  value: string
  onChange: (value: string) => void
  error: string | null
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const suggestions = useLenderSuggestions(value, open)
  const typed = value.trim()
  const options = suggestions.data ?? []
  const exact = options.some((option) => option.name.toLocaleLowerCase("es") === typed.toLocaleLowerCase("es"))
  const offerNew = typed.length > 0 && !exact
  const showList = open && (options.length > 0 || offerNew)
  const picks = [...options.map((option) => option.name), ...(offerNew ? [typed] : [])]
  const current = showList && active >= 0 && active < picks.length ? active : -1
  const optionId = (index: number) => `loan-lender-option-${index}`

  const pick = (name: string) => {
    onChange(name)
    setOpen(false)
    setActive(-1)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      setOpen(true)
      setActive(moveActiveOption(event.key, current, picks.length))
    } else if (event.key === "Enter" && current >= 0) {
      event.preventDefault()
      pick(picks[current])
    } else if (event.key === "Escape" && showList) {
      event.preventDefault()
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="loan-lender">
        ¿Quién te prestó? <span className="text-destructive">*</span>
      </Label>
      <div className="relative">
        <Input
          id="loan-lender"
          value={value}
          maxLength={120}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls="loan-lender-options"
          aria-autocomplete="list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          aria-invalid={!!error}
          className="pr-9"
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false)
            setActive(-1)
          }}
          onKeyDown={handleKeyDown}
          onChange={(event) => {
            onChange(event.target.value)
            setOpen(true)
            setActive(-1)
          }}
        />
        <IconSearch
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        {showList && (
          <div
            id="loan-lender-options"
            role="listbox"
            className="absolute z-20 mt-1 w-full rounded-md border bg-popover p-1 text-sm shadow-md"
          >
            {options.length > 0 && <p className="px-2 py-1 text-xs text-muted-foreground">Ya los usaste</p>}
            {options.map((option, index) => (
              <button
                key={option.name}
                id={optionId(index)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === current}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-muted",
                  index === current && "bg-muted"
                )}
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(option.name)
                }}
              >
                <span className="truncate">{option.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {option.loans === 1 ? "1 préstamo" : `${option.loans} préstamos`}
                </span>
              </button>
            ))}
            {offerNew && (
              <button
                id={optionId(options.length)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={current === options.length}
                className={cn(
                  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-muted",
                  current === options.length && "bg-muted"
                )}
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(typed)
                }}
              >
                <IconPlus className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Usar «{typed}» como nombre nuevo</span>
              </button>
            )}
          </div>
        )}
      </div>
      {error ? (
        <FieldError message={error} />
      ) : (
        <p className="text-xs text-muted-foreground">POS te sugiere los que ya usaste, para no escribirlos de dos formas.</p>
      )}
    </div>
  )
}

function MoneyField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  required,
}: {
  id: string
  label: string
  value: number
  onChange: (value: number) => void
  error: string | null
  hint?: string
  required?: boolean
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      <NumericFormat
        id={id}
        value={moneyInputValue(value)}
        onValueChange={(values: NumberFormatValues) => onChange(values.floatValue ?? NaN)}
        customInput={Input}
        prefix="$ "
        {...moneyInputProps}
        decimalScale={2}
        placeholder="$ 0"
        aria-invalid={!!error}
      />
      {error ? <FieldError message={error} /> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function LoanForm({ loan }: { loan?: LoanView }) {
  const router = useRouter()
  const today = businessDayKey(new Date())
  const methods = useActivePaymentMethods()
  const record = useRecordLoan()
  const update = useUpdateLoan()
  const receiptsEnabled = usePaymentReceiptsEnabled() && !loan
  const receipts = useLoanReceiptPhotos()
  const [savedId, setSavedId] = useState<string | null>(null)
  const saving = record.isPending || update.isPending || receipts.uploading
  const [edit] = useState(() => (loan ? openLoanEdit(loan, today) : null))
  const [draft, setDraft] = useState<LoanDraft>(() => edit?.draft ?? emptyLoanDraft(today))
  const [plan, setPlan] = useState<PlanDraft>(() => emptyPlanDraft(edit?.draft.loanDate ?? today))
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const set = <Key extends keyof LoanDraft>(key: Key, value: LoanDraft[Key]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const errors = loanDraftErrors(draft, today)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)
  const planErrors = planDraftErrors(plan, draft.principal, draft.loanDate)
  const shownPlan = {
    installments: submitted ? planErrors.installments : null,
    installmentAmount: submitted ? planErrors.installmentAmount : null,
    firstDate: submitted ? planErrors.firstDate : null,
    finalDate: submitted ? planErrors.finalDate : null,
    monthlyRate: submitted ? planErrors.monthlyRate : null,
  }
  const livePlan =
    planErrors.installments?.startsWith("Con estas cuotas") ? { ...shownPlan, installments: planErrors.installments } : shownPlan
  const visiblePlan = { ...livePlan, finalDate: livePlan.finalDate ?? liveFinalDateError(plan, planErrors) }
  const valid =
    Object.values(errors).every((error) => error === null) &&
    (!!loan || Object.values(planErrors).every((error) => error === null))
  const selectable = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const kept =
    loan?.disbursement && !selectable.some((method) => method.id === loan.disbursement?.paymentMethod.id)
      ? loan.disbursement.paymentMethod
      : null
  const validPrincipal = !Number.isNaN(draft.principal) && draft.principal > 0
  const validDelivered =
    !Number.isNaN(draft.disbursedAmount) && draft.disbursedAmount > 0 && draft.disbursedAmount < draft.principal
  const backHref = loan ? `/dashboard/loans/${loan.id}` : "/dashboard/loans"

  const uploadPhotos = async (loanId: string): Promise<void> => {
    const failed = await receipts.send([{ loanId, paymentId: null }])
    if (failed > 0) return
    toast.success("Préstamo registrado")
    router.push(`/dashboard/loans/${loanId}`)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || saving) return
    setServerError(null)
    try {
      if (loan && edit) {
        const changes = edit.changes(draft)
        if (Object.keys(changes).length > 0) {
          await update.mutateAsync({ id: loan.id, changes })
          toast.success("Préstamo actualizado")
        }
        router.push(`/dashboard/loans/${loan.id}`)
        return
      }
      const created = await record.mutateAsync(loanRequest(draft, planRequest(plan)))
      if (receipts.count > 0) {
        setSavedId(created.id)
        await uploadPhotos(created.id)
        return
      }
      toast.success("Préstamo registrado")
      router.push(`/dashboard/loans/${created.id}`)
    } catch (error) {
      setServerError(
        error instanceof Error
          ? error.message
          : loan
            ? "No se pudo actualizar el préstamo"
            : "No se pudo registrar el préstamo",
      )
    }
  }

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <IconArrowLeft className="size-4" aria-hidden="true" />
        {loan ? loan.lender : "Préstamos"}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{loan ? "Editar préstamo" : "Registrar préstamo"}</h1>
        <p className="text-sm text-muted-foreground">
          {loan ? "Corrige lo que anotaste mal. El cambio queda en la Bitácora." : "Solo tú lo ves. No toca la caja ni el turno."}
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="max-w-3xl space-y-4">
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Préstamo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <LenderField value={draft.lender} onChange={(value) => set("lender", value)} error={shown("lender")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <MoneyField
                id="loan-principal"
                label="Capital"
                required
                value={draft.principal}
                onChange={(value) => {
                  set("principal", value)
                  setPlan((current) => withSuggestedInstallment(current, value))
                }}
                error={shown("principal")}
                hint={draft.received ? "Lo que te prestaron, sin intereses." : "Lo que debes hoy, sin intereses."}
              />
              <div className="space-y-2">
                <Label htmlFor="loan-date">
                  Fecha del préstamo <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="loan-date"
                  type="date"
                  value={draft.loanDate}
                  max={today}
                  aria-invalid={!!shown("loanDate")}
                  onChange={(event) => {
                    const value = event.target.value
                    setPlan((current) => withLoanDate(current, draft.loanDate, value))
                    setDraft((current) => ({
                      ...current,
                      loanDate: value,
                      disbursedOn: current.disbursedOn === current.loanDate ? value : current.disbursedOn,
                    }))
                  }}
                />
                <FieldError message={shown("loanDate")} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="loan-notes">Nota (opcional)</Label>
              <Input id="loan-notes" value={draft.notes} maxLength={500} onChange={(event) => set("notes", event.target.value)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Entrada de dinero</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium" id="loan-received-label">
                ¿Entró la plata al negocio?
              </p>
              <div role="radiogroup" aria-labelledby="loan-received-label" className="grid gap-3 sm:grid-cols-2">
                <Choice
                  testId="loan-received-yes"
                  checked={draft.received}
                  title="Sí, entró"
                  hint="Cuenta como entrada de dinero."
                  onSelect={() => set("received", true)}
                />
                <Choice
                  testId="loan-received-no"
                  checked={!draft.received}
                  title="No"
                  hint="Ya lo venías pagando, o el banco le pagó directo a un vendedor."
                  onSelect={() => set("received", false)}
                />
              </div>
            </div>

            {draft.received ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="loan-disbursed-on">
                      Fecha de la entrada <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="loan-disbursed-on"
                      type="date"
                      value={draft.disbursedOn}
                      min={draft.loanDate || undefined}
                      max={today}
                      aria-invalid={!!shown("disbursedOn")}
                      onChange={(event) => set("disbursedOn", event.target.value)}
                    />
                    <FieldError message={shown("disbursedOn")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="loan-method">
                      Medio de pago <span className="text-destructive">*</span>
                    </Label>
                    <Select value={draft.paymentMethodId} onValueChange={(value) => set("paymentMethodId", value)}>
                      <SelectTrigger id="loan-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
                        <SelectValue placeholder="Escoge el medio de pago" />
                      </SelectTrigger>
                      <SelectContent>
                        {kept && <SelectItem value={kept.id}>{kept.name} (desactivado)</SelectItem>}
                        {selectable.map((method) => (
                          <SelectItem key={method.id} value={method.id}>
                            {method.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {shown("paymentMethodId") ? (
                      <FieldError message={shown("paymentMethodId")} />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Si el efectivo entró al cajón, anota también un Ingreso en tu turno.
                      </p>
                    )}
                  </div>
                </div>

                {draft.lessDelivered ? (
                  <div className="space-y-3">
                    <MoneyField
                      id="loan-disbursed-amount"
                      label="Plata que te entregaron"
                      value={draft.disbursedAmount}
                      onChange={(value) => set("disbursedAmount", value)}
                      error={shown("disbursedAmount")}
                      hint="Si te descontaron algo al desembolsar."
                    />
                    {validPrincipal && validDelivered && (
                      <Alert data-testid="loan-deducted" className="bg-muted/50">
                        <IconInfoCircle className="size-4" aria-hidden="true" />
                        <AlertDescription>{deductedText(draft.principal, draft.disbursedAmount, draft.loanDate)}</AlertDescription>
                      </Alert>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground"
                      onClick={() => setDraft((current) => ({ ...current, lessDelivered: false, disbursedAmount: NaN }))}
                    >
                      <IconX className="size-4" aria-hidden="true" />
                      Me entregaron todo
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => set("lessDelivered", true)}
                  >
                    <IconPlus className="size-4" aria-hidden="true" />
                    Me entregaron menos de lo prestado
                  </Button>
                )}
              </>
            ) : (
              <Alert className="bg-muted/50">
                <IconInfoCircle className="size-4" aria-hidden="true" />
                <AlertDescription>
                  No se crea una entrada de dinero. Escribe arriba el capital que debes hoy.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        {!loan && (
          <Card>
            <CardHeader>
              <CardTitle>Plan de cuotas</CardTitle>
            </CardHeader>
            <CardContent>
              <LoanPlanFields
                draft={plan}
                onChange={setPlan}
                principal={draft.principal}
                loanDate={draft.loanDate}
                errors={visiblePlan}
                withChoice
              />
            </CardContent>
          </Card>
        )}

        {receiptsEnabled && (
          <Card>
            <CardHeader>
              <CardTitle>Pagaré o contrato</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {savedId && receipts.failed > 0 && (
                <Alert variant="destructive" role="alert">
                  <AlertDescription>
                    <strong>El préstamo quedó guardado, pero {failedUploadText(receipts.failed).replace("El pago quedó guardado, pero ", "")}</strong>{" "}
                    Revisa tu conexión y reintenta solo la foto; el préstamo no se repite.
                  </AlertDescription>
                </Alert>
              )}
              <ReceiptField
                tiles={
                  saving
                    ? receipts.tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state }))
                    : receipts.tiles
                }
                title="Fotos"
                altPrefix="Pagaré o contrato"
                limitSubject="un préstamo"
                hint={LOAN_RECEIPT_HINT}
                error={receipts.error}
                locked={saving || savedId !== null}
                onAdd={receipts.add}
                onRemove={(tile) => receipts.remove(tile.id)}
              />
            </CardContent>
          </Card>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link href={backHref}>Cancelar</Link>
          </Button>
          {savedId && receipts.failed > 0 && !saving ? (
            <>
              <Button type="button" variant="outline" onClick={() => router.push(`/dashboard/loans/${savedId}`)}>
                Ir al préstamo sin la foto
              </Button>
              <Button type="button" onClick={() => void uploadPhotos(savedId)} data-testid="loan-photo-retry">
                Reintentar la foto
              </Button>
            </>
          ) : (
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando..." : loan ? "Guardar cambios" : "Registrar préstamo"}
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
