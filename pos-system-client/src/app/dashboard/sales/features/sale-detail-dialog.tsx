'use client';

import { useState } from 'react';
import { NumericFormat } from 'react-number-format';
import {
  IconReceipt,
  IconShoppingCart,
  IconUser,
  IconCircleCheckFilled,
  IconClock,
  IconAlertCircleFilled,
  IconX,
  IconBuildingStore,
  IconUserCircle,
  IconCalendar,
  IconFileText,
  IconAlertTriangle,
} from '@tabler/icons-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { useSaleById } from '@/hooks/useSales';
import { SalePaymentsSection } from './sale-payments-section';
import { shownSaleStatus } from './sale-status';
import { useBusinessType } from '@/hooks/useSystemConfig';
import { documentTypeLabel } from '@/lib/labels';
import { formatBusinessDateTime } from '@/lib/date-utils';
import { useStore } from '@/store';
import { canWriteOffSale, isPastDueDay, lastRecoveredAt } from '../../accounts-receivable/features/write-off';
import {
  UndoWriteOffDialog,
  WriteOffDialog,
  RecoveredWriteOffNotice,
  WrittenOffBanner,
  type WriteOffSubject,
} from '../../accounts-receivable/features/write-off-dialogs';

interface SaleDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saleId: string;
}

const getStatusBadge = (status: string) => {
  switch (status) {
    case 'PAID':
      return {
        icon: (
          <IconCircleCheckFilled className="size-4 fill-green-500 dark:fill-green-400" />
        ),
        label: 'Pagado',
        className:
          'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      };
    case 'PENDING':
      return {
        icon: (
          <IconClock className="size-4 text-yellow-600 dark:text-yellow-500" />
        ),
        label: 'Pendiente',
        className:
          'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
      };
    case 'OVERDUE':
      return {
        icon: (
          <IconAlertCircleFilled className="size-4 text-orange-600 dark:text-orange-500" />
        ),
        label: 'Vencido',
        className:
          'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
      };
    case 'CANCELLED':
      return {
        icon: <IconX className="size-4 text-red-600 dark:text-red-500" />,
        label: 'Cancelado',
        className:
          'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
      };
    default:
      return {
        icon: null,
        label: status,
        className:
          'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400',
      };
  }
};

function SaleItemsHeader() {
  return (
    <TableHeader className="bg-muted">
      <TableRow>
        <TableHead className="min-w-[200px]">Producto</TableHead>
        <TableHead className="text-right">Cantidad</TableHead>
        <TableHead className="text-right">Precio Unit.</TableHead>
        <TableHead className="text-right">Subtotal</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function SaleDetailDialog({
  open,
  onOpenChange,
  saleId,
}: SaleDetailDialogProps) {
  const { data: sale, isLoading, isFetching, error } = useSaleById(open ? saleId : null);
  const { data: businessType } = useBusinessType();
  const role = useStore((state) => state.user?.role);
  const [writingOff, setWritingOff] = useState(false);
  const [undoing, setUndoing] = useState(false);

  if (isLoading) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[95vw] sm:max-w-4xl lg:max-w-xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconReceipt className="size-5" />
              Detalle de Venta
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-12 gap-4">
            <Skeleton className="h-8 w-full max-w-64" />
            <Skeleton className="h-4 w-full max-w-48" />
            <Table loading refreshing={false}>
              <SaleItemsHeader />
              <TableBody columns={4} />
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (error) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[95vw] sm:max-w-4xl lg:max-w-xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconReceipt className="size-5" />
              Detalle de Venta
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-12 gap-4 px-4">
            <IconAlertCircleFilled className="size-12 text-destructive" />
            <p className="text-muted-foreground text-center text-sm sm:text-base break-words">
              Error al cargar la venta: {error.message}
            </p>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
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
        <DialogContent className="max-w-[95vw] sm:max-w-4xl lg:max-w-xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconReceipt className="size-5" />
              Detalle de Venta
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-12 gap-4 px-4">
            <p className="text-muted-foreground text-center">
              No se encontró la venta
            </p>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const statusBadge = getStatusBadge(shownSaleStatus(sale));
  const isOwner = role === 'OWNER';
  const writeOffSubject: WriteOffSubject = {
    kind: 'SALE',
    id: sale.id,
    saleNumber: sale.saleNumber,
    customerName: sale.customer?.name ?? 'Sin cliente',
    balance: sale.balance,
    paid: sale.paid,
  };
  const totalItems = sale.items.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[95vw] sm:max-w-4xl lg:max-w-xl max-h-[90vh] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="p-3 pr-12 sm:p-6 sm:pr-12 pb-3 sm:pb-4 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 sm:space-y-1.5 flex-1 min-w-0">
              <DialogTitle className="flex items-center gap-1.5 sm:gap-2 text-lg sm:text-2xl">
                <IconReceipt
                  className="size-5 sm:size-6 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{sale.saleNumber}</span>
              </DialogTitle>
              <DialogDescription className="text-sm sm:text-base line-clamp-2">
                Detalles completos de la transacción de venta
              </DialogDescription>
              {sale.approvedWithoutStock && (
                <Badge variant="outline">Aprobada sin stock</Badge>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <Badge
                className={`${statusBadge.className} gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 shrink-0 text-xs sm:text-sm`}
              >
                {statusBadge.icon}
                <span className="font-medium">{statusBadge.label}</span>
              </Badge>
              {sale.writeOff && sale.balance > 0 && (
                <Badge variant="secondary" className="text-muted-foreground" data-testid="sale-written-off-badge">
                  Saldo perdido
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        <Separator className="shrink-0" />

        <ScrollArea className="flex-1 overflow-auto">
          <div className="space-y-4 sm:space-y-6 px-3 sm:px-4 md:px-6 py-3 sm:py-4">
            {sale.writeOff && sale.balance > 0 && (
              <WrittenOffBanner writeOff={sale.writeOff} onUndo={isOwner ? () => setUndoing(true) : undefined} />
            )}
            {sale.writeOff && sale.balance === 0 && (
              <RecoveredWriteOffNotice kind="SALE" writeOff={sale.writeOff} lastRecoveredAt={lastRecoveredAt(sale.payments)} />
            )}
            <section className="space-y-3 sm:space-y-4">
              <h3 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                <IconFileText
                  className="size-4 sm:size-5 text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
                Información General
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 p-3 sm:p-4 bg-muted/50 rounded-lg">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <IconBuildingStore className="size-4" aria-hidden="true" />
                    <span>Tienda</span>
                  </div>
                  <p className="font-medium">
                    {sale.store.name}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <IconUserCircle className="size-4" aria-hidden="true" />
                    <span>Vendedor</span>
                  </div>
                  <p className="font-medium">
                    {sale.seller.name}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <IconUserCircle className="size-4" aria-hidden="true" />
                    <span>Registró la venta</span>
                  </div>
                  <p className="font-medium">
                    {sale.createdBy.name}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <IconCalendar className="size-4" aria-hidden="true" />
                    <span>Fecha de Venta</span>
                  </div>
                  <p className="font-medium">
                    {formatBusinessDateTime(sale.saleDate, 'longDateTime')}
                  </p>
                </div>
                {sale.dueDate && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <IconClock className="size-4" aria-hidden="true" />
                      <span>Fecha de Vencimiento</span>
                    </div>
                    <p className="font-medium">
                      {formatBusinessDateTime(sale.dueDate, 'longDay')}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {sale.customer && (
              <section className="space-y-3 sm:space-y-4">
                <h3 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                  <IconUser
                    className="size-4 sm:size-5 text-muted-foreground shrink-0"
                    aria-hidden="true"
                  />
                  Información del Cliente
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 p-3 sm:p-4 bg-muted/50 rounded-lg">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">
                      Nombre Completo
                    </p>
                    <p className="font-medium">
                      {sale.customer.name}
                    </p>
                  </div>
                  {sale.customer.email && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Email</p>
                      <p className="font-medium">{sale.customer.email}</p>
                    </div>
                  )}
                  {sale.customer.phone && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Teléfono</p>
                      <p className="font-medium">{sale.customer.phone}</p>
                    </div>
                  )}
                  {sale.customer.document && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">
                        {documentTypeLabel(sale.customer.documentType || 'Documento')}
                      </p>
                      <p className="font-medium">{sale.customer.document}</p>
                    </div>
                  )}
                </div>
              </section>
            )}

            <section className="space-y-3 sm:space-y-4">
              <h3 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                <IconShoppingCart
                  className="size-4 sm:size-5 text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
                Productos Vendidos
              </h3>

              <div className="flex flex-col gap-3 sm:hidden">
                {sale.items.map((item) => (
                  <div
                    key={item.id}
                    className="border rounded-lg p-3 space-y-3 bg-card"
                  >
                    <div className="flex items-start gap-3">
                      {item.product.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.product.image}
                          alt={item.productName}
                          className="size-12 rounded-md object-cover shrink-0"
                        />
                      )}
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="font-medium text-sm">
                          {item.productName}
                        </span>
                        {item.product.description && (
                          <span className="text-xs text-muted-foreground line-clamp-2">
                            {item.product.description}
                          </span>
                        )}
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.product.unitMeasure && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-muted rounded text-xs font-medium">
                              📦 {item.product.unitMeasure.abbreviation}
                            </span>
                          )}
                          {businessType === 'liquor_store' && (
                            <>
                              {item.product.volume && (
                                <span className="text-xs text-muted-foreground">
                                  {item.product.volume}ml
                                </span>
                              )}
                              {item.product.alcoholGrade && (
                                <span className="text-xs text-muted-foreground">
                                  {item.product.alcoholGrade}% Vol.
                                </span>
                              )}
                            </>
                          )}
                          {businessType === 'shoe_store' && (
                            <>
                              {item.product.size && (
                                <span className="text-xs text-muted-foreground">
                                  Talla: {item.product.size}
                                </span>
                              )}
                              {item.product.color && (
                                <span className="text-xs text-muted-foreground">
                                  {item.product.color}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-sm">
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          Cantidad
                        </p>
                        <p className="font-medium">{item.quantity}</p>
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          P. Unit.
                        </p>
                        <p className="font-medium">
                          <NumericFormat
                            value={item.unitPrice}
                            prefix="$"
                            thousandSeparator="."
                            decimalSeparator=","
                            displayType="text"
                          />
                        </p>
                      </div>
                      <div className="space-y-0.5 text-right">
                        <p className="text-xs text-muted-foreground">
                          Subtotal
                        </p>
                        <p className="font-semibold">
                          <NumericFormat
                            value={item.subtotal}
                            prefix="$"
                            thousandSeparator="."
                            decimalSeparator=","
                            displayType="text"
                          />
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block border rounded-lg overflow-hidden">
                <Table loading={false} refreshing={isFetching}>
                  <SaleItemsHeader />
                  <TableBody columns={4}>
                    {sale.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {item.product.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.product.image}
                                alt={item.productName}
                                className="size-10 rounded-md object-cover"
                              />
                            )}
                            <div className="flex flex-col min-w-0">
                              <span className="font-medium">
                                {item.productName}
                              </span>
                              {item.product.description && (
                                <span className="text-xs text-muted-foreground line-clamp-1">
                                  {item.product.description}
                                </span>
                              )}
                              <div className="flex flex-wrap gap-1 mt-1">
                                {item.product.unitMeasure && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-muted rounded text-xs font-medium">
                                    📦 {item.product.unitMeasure.abbreviation}
                                  </span>
                                )}
                                {businessType === 'liquor_store' && (
                                  <>
                                    {item.product.volume && (
                                      <span className="text-xs text-muted-foreground">
                                        {item.product.volume}ml
                                      </span>
                                    )}
                                    {item.product.alcoholGrade && (
                                      <span className="text-xs text-muted-foreground">
                                        {item.product.alcoholGrade}% Vol.
                                      </span>
                                    )}
                                  </>
                                )}
                                {businessType === 'shoe_store' && (
                                  <>
                                    {item.product.size && (
                                      <span className="text-xs text-muted-foreground">
                                        Talla: {item.product.size}
                                      </span>
                                    )}
                                    {item.product.color && (
                                      <span className="text-xs text-muted-foreground">
                                        {item.product.color}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {item.quantity}
                        </TableCell>
                        <TableCell className="text-right">
                          <NumericFormat
                            value={item.unitPrice}
                            prefix="$"
                            thousandSeparator="."
                            decimalSeparator=","
                            displayType="text"
                          />
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <NumericFormat
                            value={item.subtotal}
                            prefix="$"
                            thousandSeparator="."
                            decimalSeparator=","
                            displayType="text"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between items-center px-3 sm:px-4 py-2 bg-muted/50 rounded-lg">
                <p className="font-medium text-sm sm:text-base">
                  Total de artículos:
                </p>
                <p className="font-semibold text-base sm:text-lg">
                  {totalItems}
                </p>
              </div>
            </section>

            <SalePaymentsSection
              saleId={sale.id}
              saleStatus={sale.status}
              saleTotal={sale.total}
              payments={sale.payments}
              saleNumber={sale.saleNumber}
              customerName={sale.customer?.name ?? 'Sin cliente'}
              writeOff={sale.writeOff}
            />

            <section className="space-y-2 sm:space-y-3">
              <Separator />
              <div className="flex flex-col gap-2 p-3 sm:p-4 bg-primary/5 rounded-lg">
                <div className="flex justify-between items-center">
                  <p className="text-sm sm:text-base text-muted-foreground">
                    Subtotal:
                  </p>
                  <p className="font-medium text-sm sm:text-base">
                    <NumericFormat
                      value={sale.subtotal}
                      prefix="$"
                      thousandSeparator="."
                      decimalSeparator=","
                      displayType="text"
                    />
                  </p>
                </div>
                <Separator />
                <div className="flex justify-between items-center">
                  <p className="text-base sm:text-lg font-semibold">
                    Total de la Venta:
                  </p>
                  <p className="text-xl sm:text-2xl font-bold text-primary">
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
            </section>

            {sale.notes && (
              <section className="space-y-3 sm:space-y-4">
                <h3 className="text-base sm:text-lg font-semibold flex items-center gap-2">
                  <IconFileText
                    className="size-4 sm:size-5 text-muted-foreground shrink-0"
                    aria-hidden="true"
                  />
                  Notas
                </h3>
                <div className="p-3 sm:p-4 bg-muted/50 rounded-lg">
                  <p className="text-xs sm:text-sm whitespace-pre-wrap break-words">
                    {sale.notes}
                  </p>
                </div>
              </section>
            )}
          </div>
        </ScrollArea>

        <Separator className="shrink-0" />
        <div className="p-3 sm:p-6 pt-3 sm:pt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end shrink-0">
          {canWriteOffSale(sale, role) && (
            <Button
              variant="outline"
              className="w-full sm:w-auto text-red-600 hover:text-red-700 dark:text-red-400"
              onClick={() => setWritingOff(true)}
            >
              <IconAlertTriangle className="size-4" aria-hidden="true" />
              Dar por perdido
            </Button>
          )}
          <DialogClose asChild>
            <Button variant="outline" className="w-full sm:w-auto">
              Cerrar
            </Button>
          </DialogClose>
        </div>
        {isOwner && <WriteOffDialog subject={writeOffSubject} open={writingOff} onOpenChange={setWritingOff} />}
        {isOwner && sale.writeOff && (
          <UndoWriteOffDialog
            subject={writeOffSubject}
            dueDate={sale.dueDate}
            overdue={isPastDueDay(sale.dueDate)}
            writeOff={sale.writeOff}
            open={undoing}
            onOpenChange={setUndoing}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
