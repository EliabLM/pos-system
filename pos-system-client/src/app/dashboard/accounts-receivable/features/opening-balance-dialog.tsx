'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { NumericFormat, type NumberFormatValues } from 'react-number-format'
import { toast } from 'sonner'
import { IconInfoCircle, IconLoader2, IconPlus, IconSearch, IconX } from '@tabler/icons-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  useCreateCustomerOpeningBalance,
  useUpdateCustomerOpeningBalance,
  type CustomerOpeningBalanceView,
} from '@/hooks/useAccountsReceivable'
import { useCustomers } from '@/hooks/useCustomers'
import { useStores } from '@/hooks/useStores'
import { moneyInputProps, moneyInputValue } from '@/lib/money-input'
import { SEARCH_MAX_LENGTH } from '@/lib/search-limit'
import { businessDayKey } from '@/lib/time'
import { cn } from '@/lib/utils'
import { storeLabel } from './accounts-receivable'
import {
  OPENING_BALANCE_NOTICE,
  SEARCH_FAILED_MESSAGE,
  changedBalance,
  createdToast,
  dueDateHint,
  hasErrors,
  newCustomerBody,
  openingBalanceErrors,
  type NewCustomerDraft,
  type OpeningBalanceErrors,
} from './opening-balance'

type Picked = { id: string; name: string }

type OpeningBalanceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  balance?: CustomerOpeningBalanceView
}

export default function OpeningBalanceDialog({ open, onOpenChange, balance }: OpeningBalanceDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (balance ? <EditForm balance={balance} onOpenChange={onOpenChange} /> : <CreateForm onOpenChange={onOpenChange} />)}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const NO_ERRORS: OpeningBalanceErrors = { customer: null, name: null, store: null, amount: null, dueDate: null }

function useDebounced(value: string, delay = 300): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

function CustomerPicker({
  picked,
  onPick,
  onCreate,
  error,
}: {
  picked: Picked | null
  onPick: (customer: Picked | null) => void
  onCreate?: (name: string) => void
  error: string | null
}) {
  const [text, setText] = useState(picked?.name ?? '')
  const [open, setOpen] = useState(false)
  const search = useDebounced(text.trim())
  const searching = open && search !== '' && search !== picked?.name
  const customers = useCustomers({ search }, false, { limit: 8 })
  const containerRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const rows = searching ? (customers.data?.customers ?? []) : []

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  return (
    <div ref={containerRef} className="relative space-y-2">
      <Label htmlFor="opening-balance-customer">
        Cliente <Required />
      </Label>
      <div className="relative">
        <Input
          id="opening-balance-customer"
          role="combobox"
          aria-expanded={searching}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={!!error}
          autoComplete="off"
          placeholder="Busca por nombre o documento"
          value={text}
          maxLength={SEARCH_MAX_LENGTH}
          onChange={(event) => {
            setText(event.target.value)
            setOpen(true)
            if (picked) onPick(null)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
          }}
          className="pr-9"
        />
        {customers.isFetching && searching ? (
          <IconLoader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
        ) : (
          <IconSearch className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        )}
      </div>
      {searching && !customers.isFetching && customers.isError && (
        <div id={listId} role="alert" className="absolute z-50 flex w-full items-center justify-between gap-2 rounded-md border bg-popover p-2 shadow-md">
          <p className="px-1 text-sm text-destructive">{SEARCH_FAILED_MESSAGE}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void customers.refetch()}>
            Reintentar
          </Button>
        </div>
      )}
      {searching && !customers.isFetching && !customers.isError && (
        <div id={listId} role="listbox" aria-label="Clientes" className="absolute z-50 w-full rounded-md border bg-popover p-1 shadow-md">
          {rows.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Ningún cliente se llama así.</p>}
          {rows.map((customer) => {
            const name = `${customer.firstName} ${customer.lastName}`.trim()
            return (
              <button
                key={customer.id}
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onPick({ id: customer.id, name })
                  setText(name)
                  setOpen(false)
                }}
                className="flex w-full min-w-0 flex-col items-start rounded-sm px-3 py-2 text-left text-sm hover:bg-accent focus:bg-accent focus:outline-none"
              >
                <span className="flex w-full min-w-0 items-center gap-2">
                  <span className="truncate font-medium">{name}</span>
                  {!customer.isActive && (
                    <Badge variant="outline" className="shrink-0 text-muted-foreground">
                      Desactivado
                    </Badge>
                  )}
                </span>
                {(customer.document || customer.phone) && (
                  <span className="w-full truncate text-xs text-muted-foreground">
                    {[customer.document ? [customer.documentType, customer.document].filter(Boolean).join(' ') : null, customer.phone]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </button>
            )
          })}
          {onCreate && (
            <button
              type="button"
              onClick={() => {
                onCreate(text.trim())
                setOpen(false)
              }}
              className="flex w-full min-w-0 items-center gap-2 rounded-sm bg-muted/60 px-3 py-2 text-left text-sm hover:bg-accent focus:bg-accent focus:outline-none"
            >
              <IconPlus className="size-4 shrink-0" aria-hidden />
              <span className="truncate">Crear cliente «{text.trim()}»</span>
            </button>
          )}
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

function NewCustomerFields({
  draft,
  onChange,
  onCancel,
  error,
}: {
  draft: NewCustomerDraft
  onChange: (draft: NewCustomerDraft) => void
  onCancel: () => void
  error: string | null
}) {
  return (
    <fieldset className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <legend className="font-semibold">Cliente nuevo</legend>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          <IconX className="size-4" aria-hidden />
          Buscar otro
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="opening-balance-new-name">
            Nombre <Required />
          </Label>
          <Input
            id="opening-balance-new-name"
            value={draft.name}
            maxLength={255}
            aria-invalid={!!error}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="opening-balance-new-document">Documento (opcional)</Label>
          <Input
            id="opening-balance-new-document"
            value={draft.document}
            maxLength={60}
            placeholder="CC 1.143.880.214"
            onChange={(event) => onChange({ ...draft, document: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="opening-balance-new-phone">Celular (opcional)</Label>
          <Input
            id="opening-balance-new-phone"
            value={draft.phone}
            maxLength={30}
            inputMode="tel"
            onChange={(event) => onChange({ ...draft, phone: event.target.value })}
          />
          <p className="text-xs text-muted-foreground">Para cobrarle por WhatsApp.</p>
        </div>
      </div>
    </fieldset>
  )
}

interface FieldsProps {
  storeId: string
  onStoreChange: (id: string) => void
  amount: number
  onAmountChange: (amount: number) => void
  dueDate: string
  onDueDateChange: (date: string) => void
  notes: string
  onNotesChange: (notes: string) => void
  errors: OpeningBalanceErrors
}

function BalanceFields({ storeId, onStoreChange, amount, onAmountChange, dueDate, onDueDateChange, notes, onNotesChange, errors }: FieldsProps) {
  const stores = useStores()
  const today = businessDayKey(new Date())
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="opening-balance-store">
            Tienda <Required />
          </Label>
          <Select value={storeId} onValueChange={onStoreChange}>
            <SelectTrigger id="opening-balance-store" className="w-full" aria-invalid={!!errors.store} aria-label="Tienda">
              <SelectValue placeholder="Escoge una tienda" />
            </SelectTrigger>
            <SelectContent>
              {(stores.data ?? []).map((store) => (
                <SelectItem key={store.id} value={store.id}>
                  {storeLabel(store)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.store && <p className="text-sm text-destructive">{errors.store}</p>}
        </div>
        <div className="min-w-0 space-y-2">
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
            <p className="text-xs text-muted-foreground">Lo que debe hoy.</p>
          )}
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="opening-balance-due">
            Vence <Required />
          </Label>
          <Input
            id="opening-balance-due"
            type="date"
            value={dueDate}
            onChange={(event) => onDueDateChange(event.target.value)}
            aria-invalid={!!errors.dueDate}
          />
          {errors.dueDate ? (
            <p className="text-sm text-destructive">{errors.dueDate}</p>
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="opening-balance-due-hint">
              {dueDateHint(dueDate, today)}
            </p>
          )}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="opening-balance-notes">Nota (opcional)</Label>
        <Input id="opening-balance-notes" value={notes} maxLength={500} onChange={(event) => onNotesChange(event.target.value)} />
      </div>
      <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
        <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>{OPENING_BALANCE_NOTICE}</p>
      </div>
    </>
  )
}

const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback)

function CreateForm({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const create = useCreateCustomerOpeningBalance()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [newCustomer, setNewCustomer] = useState<NewCustomerDraft | null>(null)
  const [storeId, setStoreId] = useState('')
  const [amount, setAmount] = useState<number>(NaN)
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const stores = useStores()

  const errors = openingBalanceErrors({ customerId: picked?.id ?? null, newCustomer, storeId, amount, dueDate })
  const shown = submitted ? errors : NO_ERRORS

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (hasErrors(errors) || create.isPending) return
    const customer = newCustomer ? newCustomerBody(newCustomer) : null
    setServerError(null)
    try {
      const created = await create.mutateAsync({
        ...(customer ? { customer } : { customerId: picked?.id ?? '' }),
        storeId,
        amount,
        dueDate,
        notes: notes.trim() || null,
      })
      toast.success(
        createdToast({
          customerName: `${created.customer.firstName} ${created.customer.lastName}`.trim(),
          amount: created.amount,
          storeName: created.store.name,
          dueDate: created.dueDate,
        }),
      )
      onOpenChange(false)
    } catch (error) {
      setServerError(messageOf(error, 'No se pudo anotar el saldo inicial. Inténtalo de nuevo.'))
    }
  }

  const onlyStore = stores.data?.length === 1 ? stores.data[0]?.id : undefined
  useEffect(() => {
    if (onlyStore && !storeId) setStoreId(onlyStore)
  }, [onlyStore, storeId])

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Anotar saldo inicial</DialogTitle>
          <DialogDescription>Lo que un cliente ya debía antes de usar POS Ágil.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        {newCustomer ? (
          <NewCustomerFields draft={newCustomer} onChange={setNewCustomer} onCancel={() => setNewCustomer(null)} error={shown.name} />
        ) : (
          <CustomerPicker
            picked={picked}
            onPick={setPicked}
            onCreate={(name) => {
              setPicked(null)
              setNewCustomer({ name, document: '', phone: '' })
            }}
            error={shown.customer}
          />
        )}

        <BalanceFields
          storeId={storeId}
          onStoreChange={setStoreId}
          amount={amount}
          onAmountChange={setAmount}
          dueDate={dueDate}
          onDueDateChange={setDueDate}
          notes={notes}
          onNotesChange={setNotes}
          errors={shown}
        />

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Guardando...' : newCustomer ? 'Crear cliente y guardar' : 'Guardar'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

function EditForm({ balance, onOpenChange }: { balance: CustomerOpeningBalanceView; onOpenChange: (open: boolean) => void }) {
  const update = useUpdateCustomerOpeningBalance(balance.id)
  const customerName = `${balance.customer.firstName} ${balance.customer.lastName}`.trim()
  const [opened] = useState(balance)
  const [picked, setPicked] = useState<Picked | null>({ id: balance.customer.id, name: customerName })
  const [storeId, setStoreId] = useState(balance.store.id)
  const [amount, setAmount] = useState<number>(balance.amount)
  const [dueDate, setDueDate] = useState(balance.dueDate)
  const [notes, setNotes] = useState(balance.notes ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const errors = openingBalanceErrors({ customerId: picked?.id ?? null, newCustomer: null, storeId, amount, dueDate })
  const shown = submitted ? errors : NO_ERRORS

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (hasErrors(errors) || update.isPending || !picked) return
    const changes = changedBalance(opened, { customerId: picked.id, storeId, amount, dueDate, notes })
    if (Object.keys(changes).length === 0) {
      onOpenChange(false)
      return
    }
    setServerError(null)
    try {
      await update.mutateAsync(changes)
      toast.success('Saldo inicial actualizado.')
      onOpenChange(false)
    } catch (error) {
      setServerError(messageOf(error, 'No se pudo guardar el cambio. Inténtalo de nuevo.'))
    }
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Editar saldo inicial</DialogTitle>
          <DialogDescription>{customerName} · no tiene abonos, así que se puede cambiar.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <CustomerPicker picked={picked} onPick={setPicked} error={shown.customer} />

        <BalanceFields
          storeId={storeId}
          onStoreChange={setStoreId}
          amount={amount}
          onAmountChange={setAmount}
          dueDate={dueDate}
          onDueDateChange={setDueDate}
          notes={notes}
          onNotesChange={setNotes}
          errors={shown}
        />

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={update.isPending} className={cn(update.isPending && 'opacity-80')}>
            {update.isPending ? 'Guardando...' : 'Guardar cambios'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
