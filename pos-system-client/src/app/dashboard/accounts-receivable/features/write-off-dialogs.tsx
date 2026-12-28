'use client'

import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiClientError } from '@pos/api-client'
import { IconAlertTriangle, IconArrowBackUp, IconInfoCircle } from '@tabler/icons-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  useUndoOpeningBalanceWriteOff,
  useUndoSaleWriteOff,
  useWriteOffOpeningBalance,
  useWriteOffSale,
} from '@/hooks/useWriteOffs'
import { cn } from '@/lib/utils'
import {
  undoWriteOffPrompt,
  undoWriteOffToast,
  WRITE_OFF_REASON_MAX,
  writeOffBanner,
  recoveredWriteOffNotice,
  writeOffPrompt,
  WRITE_OFF_UNKNOWN_NOTICE,
  writeOffOutcome,
  writeOffReasonError,
  writeOffToast,
  type WriteOffView,
} from './write-off'

export type WriteOffSubject =
  | { kind: 'SALE'; id: string; saleNumber: string; customerName: string; balance: number; paid: number }
  | { kind: 'OPENING_BALANCE'; id: string; saleNumber: null; customerName: string; balance: number; paid: number }

const failureText = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message ? failure.message : fallback

function useWriteOff(kind: WriteOffSubject['kind']) {
  const sale = useWriteOffSale()
  const openingBalance = useWriteOffOpeningBalance()
  const queryClient = useQueryClient()
  return {
    pending: sale.isPending || openingBalance.isPending,
    run: (id: string, reason: string) =>
      kind === 'SALE' ? sale.mutateAsync({ saleId: id, reason }) : openingBalance.mutateAsync({ id, reason }),
    reread: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ['sale'] }, { throwOnError: true }),
        queryClient.refetchQueries({ queryKey: ['sales'] }, { throwOnError: true }),
      ]),
    forget: () => (kind === 'SALE' ? sale.forget() : openingBalance.forget()),
  }
}

function useUndo(kind: WriteOffSubject['kind']) {
  const sale = useUndoSaleWriteOff()
  const openingBalance = useUndoOpeningBalanceWriteOff()
  return {
    pending: sale.isPending || openingBalance.isPending,
    run: (id: string) => (kind === 'SALE' ? sale.mutateAsync(id) : openingBalance.mutateAsync(id)),
  }
}

export function WriteOffDialog({
  subject,
  open,
  onOpenChange,
}: {
  subject: WriteOffSubject
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const writeOff = useWriteOff(subject.kind)
  const undo = useUndo(subject.kind)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [frozen, setFrozen] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const prompt = writeOffPrompt(subject)

  useEffect(() => {
    if (!open) return
    setReason('')
    setReasonError(null)
    setFailure(null)
    setFrozen(false)
  }, [open])

  const undoFromToast = async () => {
    try {
      await undo.run(subject.id)
      toast.success(undoWriteOffToast(subject))
    } catch (error) {
      toast.error(failureText(error, 'No se pudo deshacer. Inténtalo de nuevo.'))
    }
  }

  const confirm = async () => {
    const invalid = writeOffReasonError(reason)
    setReasonError(invalid)
    if (invalid) return
    setFailure(null)
    try {
      await writeOff.run(subject.id, reason.trim())
      setFrozen(false)
      toast.success(writeOffToast(subject), {
        duration: 10_000,
        action: { label: 'Deshacer', onClick: () => void undoFromToast() },
      })
      onOpenChange(false)
    } catch (error) {
      const status = error instanceof ApiClientError ? error.status : null
      const unknown = writeOffOutcome(status) === 'UNKNOWN'
      setFrozen(unknown)
      setFailure(unknown ? WRITE_OFF_UNKNOWN_NOTICE : failureText(error, 'No se pudo dar por perdido. Inténtalo de nuevo.'))
    }
  }

  const discard = async () => {
    setDiscarding(true)
    try {
      await writeOff.reread()
      writeOff.forget()
      setFrozen(false)
      onOpenChange(false)
    } catch {
      setFailure('No pudimos revisar cómo quedó. Revisa tu conexión y vuelve a intentarlo.')
    } finally {
      setDiscarding(false)
    }
  }

  const changeOpen = (next: boolean) => {
    if (!next && (frozen || writeOff.pending)) return
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="write-off-dialog">
        <DialogHeader>
          <DialogTitle className="break-words">{prompt.title}</DialogTitle>
          <DialogDescription>{prompt.subtitle}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 rounded-lg bg-red-500/10 p-3 sm:p-4">
            <p className="text-sm text-red-600 dark:text-red-400">Se pierde</p>
            <p className="break-words text-xl font-bold tabular-nums text-red-600 sm:text-2xl dark:text-red-400" data-testid="write-off-loss">
              {prompt.loss}
            </p>
            <p className="text-xs text-muted-foreground">Todo lo que falta</p>
          </div>
          <div className="min-w-0 rounded-lg bg-muted p-3 sm:p-4">
            <p className="text-sm text-muted-foreground">Ya abonó</p>
            <p className="break-words text-xl font-bold tabular-nums sm:text-2xl">{prompt.paid}</p>
            <p className="text-xs text-muted-foreground">Se queda como está</p>
          </div>
        </div>

        <ul className="list-disc space-y-2 pl-5 text-sm">
          {prompt.bullets.map((bullet) => (
            <li key={bullet.text}>
              {bullet.strong && <strong>{bullet.strong} </strong>}
              {bullet.text}
            </li>
          ))}
        </ul>

        <div className="space-y-2">
          <Label htmlFor="write-off-reason">
            Motivo <span className="text-red-600 dark:text-red-400">*</span>
          </Label>
          <Textarea
            id="write-off-reason"
            value={reason}
            maxLength={WRITE_OFF_REASON_MAX + 50}
            placeholder="¿Por qué no va a pagar?"
            aria-invalid={reasonError !== null}
            aria-describedby="write-off-reason-hint"
            readOnly={frozen}
            className={cn('min-h-20', reasonError && 'border-red-500 focus-visible:ring-red-500/30')}
            onChange={(event) => {
              setReason(event.target.value)
              if (reasonError) setReasonError(writeOffReasonError(event.target.value))
            }}
          />
          <p
            id="write-off-reason-hint"
            className={cn('text-sm', reasonError ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}
            role={reasonError ? 'alert' : undefined}
          >
            {reasonError ?? prompt.hint}
          </p>
        </div>

        {failure && (
          <Alert variant="destructive" role="alert" data-testid={frozen ? 'write-off-frozen' : undefined}>
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}

        <DialogFooter className="gap-2">
          {frozen ? (
            <Button type="button" variant="outline" disabled={discarding || writeOff.pending} onClick={() => void discard()}>
              {discarding ? 'Revisando...' : 'Descartar'}
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          )}
          <Button type="button" variant="destructive" disabled={writeOff.pending || discarding} onClick={() => void confirm()}>
            {writeOff.pending ? 'Guardando...' : frozen ? 'Reintentar' : prompt.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function UndoWriteOffDialog({
  subject,
  dueDate,
  overdue,
  writeOff,
  open,
  onOpenChange,
}: {
  subject: WriteOffSubject
  dueDate: string | null
  overdue: boolean
  writeOff: WriteOffView
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const undo = useUndo(subject.kind)
  const [failure, setFailure] = useState<string | null>(null)
  const prompt = undoWriteOffPrompt({ ...subject, dueDate, overdue, markedAt: writeOff.markedAt })

  useEffect(() => {
    if (open) setFailure(null)
  }, [open])

  const confirm = async () => {
    setFailure(null)
    try {
      await undo.run(subject.id)
      toast.success(undoWriteOffToast(subject))
      onOpenChange(false)
    } catch (error) {
      setFailure(failureText(error, 'No se pudo deshacer. Inténtalo de nuevo.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="undo-write-off-dialog">
        <DialogHeader>
          <DialogTitle>¿Deshacer el saldo perdido?</DialogTitle>
          <DialogDescription className="text-foreground">
            {prompt.lead} {prompt.due && <strong>{prompt.due}</strong>}
            {prompt.tail}
          </DialogDescription>
        </DialogHeader>
        {failure && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" disabled={undo.pending} onClick={() => void confirm()}>
            {undo.pending ? 'Deshaciendo...' : 'Deshacer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function RecoveredWriteOffNotice({
  kind,
  writeOff,
  lastRecoveredAt,
}: {
  kind: WriteOffSubject['kind']
  writeOff: WriteOffView
  lastRecoveredAt: string | null
}) {
  return (
    <p data-testid="recovered-write-off" className="flex items-start gap-2 rounded-lg bg-muted px-4 py-2.5 text-sm">
      <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{recoveredWriteOffNotice({ kind, writeOff, lastRecoveredAt })}</span>
    </p>
  )
}

export function WrittenOffBanner({
  writeOff,
  onUndo,
}: {
  writeOff: WriteOffView
  onUndo?: (() => void) | undefined
}) {
  const banner = writeOffBanner({ writeOff })
  return (
    <div
      data-testid="written-off-banner"
      className="flex flex-col gap-3 rounded-xl border bg-muted/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <IconAlertTriangle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 text-sm">
          <p className="break-words">
            <strong>{banner.title}</strong> · <span className="tabular-nums">{banner.amount}</span>
            {banner.recovery && <span data-testid="written-off-recovery"> · {banner.recovery}</span>}
          </p>
          <p className="break-words text-muted-foreground">{banner.detail}</p>
        </div>
      </div>
      {onUndo && (
        <Button variant="outline" size="sm" className="w-full shrink-0 sm:w-auto" onClick={onUndo}>
          <IconArrowBackUp className="size-4" aria-hidden="true" />
          Deshacer
        </Button>
      )}
    </div>
  )
}
