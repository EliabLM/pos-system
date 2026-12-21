'use client';

import { useState } from 'react';
import {
  IconDotsVertical,
  IconEye,
  IconBan,
} from '@tabler/icons-react';
import { Sale } from '@pos/core/prisma/browser';
import type { Serialized } from '@/interfaces';
import Swal from 'sweetalert2';
import { CANCEL_REASON_MAX_LENGTH } from '@pos/core/cancel-reason';
import { toast } from 'sonner';
import { useCancelSale } from '@/hooks/useSales';
import { useStore } from '@/store';
import { canCancelSale, canMutate } from '@/lib/rbac';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { SaleDetailDialog } from './sale-detail-dialog';
import {
  cancelSaleErrorMessage,
  runCancelSalePreConfirm,
} from './cancel-sale-prompt';
import { CancelSaleDialog } from './cancel-sale-dialog';

type SaleWithRelations = Serialized<Sale> & {
  user?: {
    id: string;
    username?: string | null;
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  };
  store?: {
    id: string;
    name: string;
  };
  customer?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  saleItems?: unknown[];
  salePayments?: unknown[];
  _count?: {
    saleItems: number;
    salePayments: number;
  };
};

interface SaleActionComponentProps {
  item: SaleWithRelations;
}

export const SaleActionComponent = ({ item }: SaleActionComponentProps) => {
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const cancelSaleMutation = useCancelSale();

  const user = useStore((state) => state.user);
  const userRole = user?.role || '';

  const cancelsInDialog = canMutate(userRole);
  const hasCancelPermission = canCancelSale(userRole);

  const handleViewDetail = () => {
    setDetailDialogOpen(true);
  };

  const handleOpenCancelDialog = () => {
    setCancelDialogOpen(true);
  };

  const handleCancelSale = async () => {
    try {
      const result = await Swal.fire({
        icon: 'warning',
        title: '¿Anular venta?',
        text: '¿Estás seguro de que deseas anular esta venta?',
        input: 'textarea',
        inputLabel: 'Motivo',
        inputPlaceholder: 'Por qué se anula',
        inputAttributes: { maxlength: String(CANCEL_REASON_MAX_LENGTH) },
        confirmButtonText: 'Sí, anular',
        cancelButtonText: 'No, mantener',
        showCancelButton: true,
        showConfirmButton: true,
        showLoaderOnConfirm: true,
        confirmButtonColor: '#dc2626',
        preConfirm: async (reason: string) => {
          return runCancelSalePreConfirm({
            reason,
            showValidationMessage: (message) =>
              Swal.showValidationMessage(message),
            cancel: (cancelReason) =>
              cancelSaleMutation.mutateAsync({
                saleId: item.id,
                reason: cancelReason,
              }),
          });
        },
        allowOutsideClick: () => !Swal.isLoading(),
      });

      if (result.isConfirmed) {
        toast.success('Venta anulada exitosamente');
      }
    } catch (error) {
      console.error('Error anulando la venta:', error);
      toast.error(cancelSaleErrorMessage(error));
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="data-[state=open]:bg-muted text-muted-foreground flex size-8"
            size="icon"
            aria-label="Abrir menú de acciones"
          >
            <IconDotsVertical className="size-4" aria-hidden="true" />
            <span className="sr-only">Abrir menú de acciones</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onClick={handleViewDetail} className="gap-2">
            <IconEye className="size-4" aria-hidden="true" />
            <span>Ver Detalle</span>
          </DropdownMenuItem>

          {hasCancelPermission && <DropdownMenuSeparator />}

          {hasCancelPermission && (
            <DropdownMenuItem
              variant="destructive"
              onClick={cancelsInDialog ? handleOpenCancelDialog : handleCancelSale}
              className="gap-2"
              disabled={item.status === 'CANCELLED'}
            >
              <IconBan className="size-4" aria-hidden="true" />
              <span>Anular venta</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <SaleDetailDialog
        open={detailDialogOpen}
        onOpenChange={setDetailDialogOpen}
        saleId={item.id}
      />

      {cancelsInDialog && (
        <CancelSaleDialog
          open={cancelDialogOpen}
          onOpenChange={setCancelDialogOpen}
          saleId={item.id}
        />
      )}
    </>
  );
};
