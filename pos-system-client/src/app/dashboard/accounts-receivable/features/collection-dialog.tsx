'use client'

import { IconAlertTriangle, IconBrandWhatsapp, IconRefresh } from '@tabler/icons-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useCollectionMessage, useRecordCollectionOpened } from '@/hooks/useAccountsReceivable'
import { collectionOpenLabel, collectionOpenedText, collectionErrorText, collectionPanelOf, collectionRecordFailedText } from './collection'

interface Props {
  customerId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function CollectionDialog({ customerId, open, onOpenChange }: Props) {
  const { data, isFetching, isError, refetch } = useCollectionMessage(customerId)
  const panel = collectionPanelOf({ data, isError })
  const record = useRecordCollectionOpened(customerId)
  const preview = panel === 'ready' && data && data.url && data.message ? { ...data, url: data.url, message: data.message } : null

  const openWhatsApp = async () => {
    if (!preview) return
    window.open(preview.url, '_blank', 'noopener,noreferrer')
    onOpenChange(false)
    try {
      await record.mutateAsync()
      toast.success(collectionOpenedText(preview.customer.firstName))
    } catch {
      toast.warning(collectionRecordFailedText)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-lg" data-testid="collection-dialog">
        <DialogHeader>
          <DialogTitle>Cobrar por WhatsApp</DialogTitle>
          <DialogDescription className="sr-only">Revisa el mensaje antes de abrir WhatsApp.</DialogDescription>
        </DialogHeader>

        {preview ? (
          <div className="space-y-4">
            {preview.warnings.length > 0 && (
              <div
                role="alert"
                data-testid="collection-warnings"
                className="space-y-2 rounded-lg border border-amber-300 bg-amber-500/10 p-3 text-sm text-red-700 dark:text-red-400"
              >
                {preview.warnings.map((warning) => (
                  <p key={warning.kind} data-testid={`collection-warning-${warning.kind}`} className="flex items-start gap-2">
                    <IconAlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>{warning.title}</strong> {warning.detail}
                    </span>
                  </p>
                ))}
              </div>
            )}
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Para</p>
              <p data-testid="collection-recipient">
                {preview.customer.firstName} · {preview.phoneLabel}
              </p>
            </div>
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Mensaje</p>
              <p data-testid="collection-message" className="whitespace-pre-wrap break-words rounded-lg bg-muted px-3.5 py-3">
                {preview.message}
              </p>
              <p className="text-xs text-muted-foreground">Lo puedes cambiar en WhatsApp antes de enviarlo. POS no envía nada.</p>
            </div>
          </div>
        ) : panel === 'error' ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center" role="alert">
            <IconAlertTriangle className="size-6 text-red-600 dark:text-red-400" aria-hidden="true" />
            <p className="text-sm">{collectionErrorText}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <IconRefresh className="size-4" aria-hidden="true" />
              Reintentar
            </Button>
          </div>
        ) : panel === 'unavailable' ? (
          <p className="py-4 text-sm text-muted-foreground" data-testid="collection-unavailable">
            Este cliente ya no tiene un celular válido o saldo por cobrar en lo que ves. Cierra y revisa su cuenta.
          </p>
        ) : (
          <div className="space-y-3" aria-busy="true" aria-label="Preparando el mensaje">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-20 w-full" />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={() => void openWhatsApp()}
            disabled={!preview || isFetching}
            className="bg-green-600 text-white hover:bg-green-700"
            data-testid="collection-open"
          >
            <IconBrandWhatsapp className="size-4" aria-hidden="true" />
            {collectionOpenLabel(preview?.warnings ?? [])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
