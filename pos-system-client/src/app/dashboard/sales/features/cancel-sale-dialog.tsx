'use client';

import { IconAlertCircleFilled, IconBan } from '@tabler/icons-react';
import { toast } from 'sonner';
import { NumericFormat } from 'react-number-format';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { useCancelSale, useSaleById } from '@/hooks/useSales';
import { shownSaleStatus } from './sale-status';

interface CancelSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saleId: string;
  onSuccess?: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  PAID: 'Pagada',
  PENDING: 'Pendiente',
  OVERDUE: 'Vencida',
  CANCELLED: 'Anulada',
};

export function CancelSaleDialog({
  open,
  onOpenChange,
  saleId,
  onSuccess,
}: CancelSaleDialogProps) {
  const { data: sale, isLoading, error } = useSaleById(open ? saleId : null);
  const cancelSaleMutation = useCancelSale();

  const title = (
    <DialogTitle className="flex items-center gap-2">
      <IconBan className="size-5" aria-hidden="true" />
      Anular venta
    </DialogTitle>
  );

  if (isLoading) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>{title}</DialogHeader>
          <div className="flex flex-col items-center justify-center py-8 gap-4">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-32 w-full" />
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (error) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>{title}</DialogHeader>
          <div className="flex flex-col items-center justify-center py-8 gap-4">
            <IconAlertCircleFilled className="size-12 text-destructive" />
            <p className="text-muted-foreground text-center">
              No se pudo cargar la venta: {error.message}
            </p>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (!sale) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>{title}</DialogHeader>
          <div className="flex flex-col items-center justify-center py-8 gap-4">
            <p className="text-muted-foreground">No se encontró la venta</p>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const status = shownSaleStatus(sale);
  const isCancelled = sale.status === 'CANCELLED';

  const handleSubmit = async () => {
    try {
      await cancelSaleMutation.mutateAsync({
        saleId,
        reason: `Venta anulada ${saleId}`,
      });
      toast.success('Venta anulada exitosamente');
      onOpenChange(false);
      onSuccess?.();
    } catch (error) {
      console.error('Error anulando la venta:', error);
      toast.error(
        error instanceof Error && error.message.trim()
          ? error.message
          : 'No se pudo anular la venta',
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          {title}
          <DialogDescription>
            Venta: <span className="font-semibold">{sale.saleNumber}</span>
          </DialogDescription>
        </DialogHeader>

        <Separator />

        <div className="space-y-4">
          <div className="p-4 bg-muted/50 rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Estado actual</p>
              <Badge variant="outline">{STATUS_LABELS[status] ?? status}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Fecha</p>
              <p className="text-sm font-medium">
                {new Date(sale.saleDate).toLocaleDateString('es-ES', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Total</p>
              <p className="text-sm font-semibold">
                <NumericFormat
                  value={sale.total}
                  prefix="$"
                  thousandSeparator="."
                  decimalSeparator=","
                  displayType="text"
                />
              </p>
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            {isCancelled
              ? 'Esta venta ya está anulada.'
              : 'Al anular la venta se devuelve el stock y el dinero cobrado. No se puede deshacer. Para cobrar una venta registra sus abonos.'}
          </p>
        </div>

        <Separator />
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={cancelSaleMutation.isPending}
          >
            Volver
          </Button>
          <Button
            variant="destructive"
            onClick={handleSubmit}
            disabled={isCancelled || cancelSaleMutation.isPending}
          >
            {cancelSaleMutation.isPending ? 'Anulando...' : 'Anular venta'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
