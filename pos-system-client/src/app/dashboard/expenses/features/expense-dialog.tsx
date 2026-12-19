"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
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
import { Textarea } from "@/components/ui/textarea"
import { useCreateExpense, useExpenseCategories } from "@/hooks/useExpenses"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { useStores } from "@/hooks/useStores"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { WHOLE_BUSINESS } from "./expense-format"

const WHOLE_BUSINESS_VALUE = "whole-business"

interface RecordExpenseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function RecordExpenseDialog({ open, onOpenChange }: RecordExpenseDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <RecordExpenseForm onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

function RecordExpenseForm({ onOpenChange }: Pick<RecordExpenseDialogProps, "onOpenChange">) {
  const today = businessDayKey(new Date())
  const categories = useExpenseCategories()
  const methods = useActivePaymentMethods()
  const stores = useStores(true)
  const create = useCreateExpense()

  const [expenseDate, setExpenseDate] = useState(today)
  const [amount, setAmount] = useState<number>(NaN)
  const [categoryId, setCategoryId] = useState("")
  const [paymentMethodId, setPaymentMethodId] = useState("")
  const [storeId, setStoreId] = useState(WHOLE_BUSINESS_VALUE)
  const [notes, setNotes] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const selectableMethods = (methods.data ?? []).filter((method) => method.type !== "CREDIT")

  const errors = {
    expenseDate: !expenseDate
      ? "Escoge la fecha del gasto"
      : expenseDate > today
        ? "La fecha del gasto no puede ser futura"
        : null,
    amount: Number.isNaN(amount) || amount <= 0 ? "Escribe un monto mayor a 0" : null,
    categoryId: categoryId ? null : "Escoge la categoría",
    paymentMethodId: paymentMethodId ? null : "Escoge el medio de pago",
  }
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || create.isPending) return
    setServerError(null)
    try {
      await create.mutateAsync({
        expenseDate,
        amount,
        categoryId,
        paymentMethodId,
        storeId: storeId === WHOLE_BUSINESS_VALUE ? null : storeId,
        notes: notes.trim() || null,
      })
      toast.success("Gasto registrado")
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo registrar el gasto")
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Registrar gasto</DialogTitle>
          <DialogDescription>Lo que pagaste por operar tu negocio. No sale de la caja.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="expense-date">Fecha</Label>
          <Input
            id="expense-date"
            type="date"
            value={expenseDate}
            max={today}
            onChange={(event) => setExpenseDate(event.target.value)}
            aria-invalid={!!shown("expenseDate")}
          />
          {shown("expenseDate") && <p className="text-sm text-destructive">{shown("expenseDate")}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="expense-amount">Monto</Label>
          <NumericFormat
            id="expense-amount"
            value={moneyInputValue(amount)}
            onValueChange={(values: NumberFormatValues) => setAmount(values.floatValue ?? NaN)}
            customInput={Input}
            prefix="$"
            {...moneyInputProps}
            decimalScale={2}
            placeholder="$0"
            aria-invalid={!!shown("amount")}
          />
          {shown("amount") && <p className="text-sm text-destructive">{shown("amount")}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="expense-category">Categoría</Label>
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger id="expense-category" className="w-full" aria-invalid={!!shown("categoryId")}>
              <SelectValue placeholder="Escoge una categoría" />
            </SelectTrigger>
            <SelectContent>
              {(categories.data ?? []).map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {shown("categoryId") && <p className="text-sm text-destructive">{shown("categoryId")}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="expense-method">Medio de pago</Label>
          <Select value={paymentMethodId} onValueChange={setPaymentMethodId}>
            <SelectTrigger id="expense-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
              <SelectValue placeholder="Escoge el medio de pago" />
            </SelectTrigger>
            <SelectContent>
              {selectableMethods.map((method) => (
                <SelectItem key={method.id} value={method.id}>
                  {method.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {shown("paymentMethodId") && <p className="text-sm text-destructive">{shown("paymentMethodId")}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="expense-store">Tienda</Label>
          <Select value={storeId} onValueChange={setStoreId}>
            <SelectTrigger id="expense-store" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={WHOLE_BUSINESS_VALUE}>{WHOLE_BUSINESS}</SelectItem>
              {(stores.data ?? []).map((store) => (
                <SelectItem key={store.id} value={store.id}>
                  {store.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="expense-notes">Nota (opcional)</Label>
          <Textarea
            id="expense-notes"
            value={notes}
            maxLength={500}
            rows={2}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Guardando..." : "Registrar gasto"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
