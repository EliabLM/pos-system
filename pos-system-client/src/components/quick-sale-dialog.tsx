'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { NumberFormatValues, NumericFormat } from 'react-number-format';
import { moneyInputProps, moneyInputValue } from '@/lib/money-input';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from 'sonner';
import {
  IconBolt,
  IconBuildingStore,
  IconCalendar,
  IconCash,
  IconCheck,
  IconPackage,
  IconMinus,
  IconPlus,
  IconUser,
  IconChevronDown,
} from '@tabler/icons-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ProductFilterCombobox } from '@/components/product-filter-combobox';

import { useStore } from '@/store';
import { isAdmin } from '@/lib/rbac';
import { SaleStockError, useCreateSale } from '@/hooks/useSales';
import type { StockShortage } from '@/interfaces';
import type { CreateSaleInput } from '@/actions/sale/sale.schemas';
import { StockApprovalDialog } from '@/components/stock-approval-dialog';
import { adjustCartToStock, shortLines, STOCK_REJECTION_NOTICE } from '@/lib/sale-cart';
import { StockLeftBadge } from '@/components/stock-left-badge';
import { formatCurrency } from '@/app/dashboard/features/sales-chart-tooltip';
import { cn } from '@/lib/utils';
import { useActiveProducts } from '@/hooks/useProducts';
import { useActiveStores } from '@/hooks/useStores';
import { useActivePaymentMethods } from '@/hooks/usePaymentMethods';
import { useActiveSellers, useMySeller } from '@/hooks/useSellers';
import { useBusinessType } from '@/hooks/useSystemConfig';
import { useMyOpenShift } from '@/hooks/useShifts';
import { useSaleStore } from '@/hooks/useSaleStore';

// Props interface
interface QuickSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

// Validation schema
const validationSchema = yup.object({
  storeId: yup.string().required('La tienda es requerida'),
  productId: yup.string().required('El producto es requerido'),
  quantity: yup
    .number()
    .required('La cantidad es requerida')
    .min(1, 'La cantidad mínima es 1')
    .integer('La cantidad debe ser un número entero'),
  unitPrice: yup
    .number()
    .required('El precio es requerido')
    .min(0.01, 'El precio debe ser mayor a 0')
    .test('max-decimals', 'Máximo 2 decimales', function (value) {
      if (!value) return true;
      return /^\d+(\.\d{1,2})?$/.test(value.toString());
    }),
});

type QuickSaleFormData = yup.InferType<typeof validationSchema>;

/**
 * QuickSaleDialog - Modal for rapid single-product cash sales
 *
 * This component provides a streamlined interface for registering quick sales with:
 * - Store preselected from the OWNER's open shift or the user's assigned store
 *   (store selector for an OWNER without one)
 * - Product search with stock validation
 * - Editable quantity and unit price
 * - Auto-calculated totals (subtotal, tax, total)
 * - Fixed payment method (CASH) and status (PAID)
 *
 * @param open - Controls dialog visibility
 * @param onOpenChange - Callback when dialog open state changes
 * @param onSuccess - Optional callback on successful sale creation
 */
export function QuickSaleDialog({
  open,
  onOpenChange,
  onSuccess,
}: QuickSaleDialogProps) {
  // Get user data from Zustand store
  const user = useStore((state) => state.user);
  // Admins sell at the list price; the server enforces it
  const priceLocked = isAdmin(user?.role ?? '');
  // Only the owner sells past the stock: it approves it on the spot (#328).
  const stockCapped = isAdmin(user?.role ?? '');
  // The sale the server rejected for stock, while the owner decides.
  const [toApprove, setToApprove] = useState<{ sale: CreateSaleInput; shortages: StockShortage[] } | null>(
    null
  );

  // Fetch data with hooks
  const { data: products } = useActiveProducts(undefined, { screen: 'sale', enabled: open });
  const { data: stores, isLoading: isLoadingStores } = useActiveStores();
  const { data: paymentMethods, isLoading: isLoadingPaymentMethods } =
    useActivePaymentMethods();
  const { data: businessType } = useBusinessType();
  const { data: sellers, isLoading: isLoadingSellers } = useActiveSellers();
  const mySeller = useMySeller();
  const openShift = useMyOpenShift();
  const createSaleMutation = useCreateSale();

  // Local state for selected product details
  const [selectedProduct, setSelectedProduct] = useState<{
    id: string;
    name: string;
    price: number;
    stock: number;
    image: string | null;
    sku: string | null;
    unitMeasure?: { abbreviation: string; name: string } | null;
    volume?: number | null;
    alcoholGrade?: number | null;
    size?: string | null;
    color?: string | null;
  } | null>(null);

  // Seller the sale is attributed to (#75): own seller by default, changeable.
  const [sellerId, setSellerId] = useState('');

  const { shiftStoreId, defaultStoreId } = useSaleStore();

  // Determine if user can select store (OWNER without storeId)
  const showStoreSelector = useMemo(() => {
    return user?.role === 'OWNER' && !user.storeId;
  }, [user]);

  // Initialize form with React Hook Form
  const form = useForm<QuickSaleFormData>({
    resolver: yupResolver(validationSchema),
    defaultValues: {
      storeId: defaultStoreId,
      productId: '',
      quantity: 1,
      unitPrice: 0,
    },
    mode: 'onChange',
  });

  // Watch form values for calculations
  const quantity = form.watch('quantity');
  const unitPrice = form.watch('unitPrice');
  const productId = form.watch('productId');
  const storeId = form.watch('storeId');

  // The latest stock of the chosen product, as it is refreshed while it sells.
  const availableStock = selectedProduct
    ? (products?.find((p) => p.id === selectedProduct.id)?.currentStock ?? selectedProduct.stock)
    : null;
  const left =
    selectedProduct && availableStock !== null
      ? shortLines(
          [{ productId: selectedProduct.id, quantity }],
          new Map([[selectedProduct.id, availableStock]])
        ).get(selectedProduct.id)
      : undefined;

  // Get store name for display
  const storeName = useMemo(
    () => stores?.find((s) => s.id === storeId)?.name ?? 'Tienda Principal',
    [storeId, stores]
  );

  // Default to the last seller used in the open shift (#77); before the first
  // sale of the shift, the seller of the account that registers the sale.
  useEffect(() => {
    const preferredSellerId = openShift.data?.lastSellerId ?? mySeller.data?.id;
    if (preferredSellerId && !sellerId) setSellerId(preferredSellerId);
  }, [openShift.data?.lastSellerId, mySeller.data, sellerId]);

  const selectedSeller = useMemo(
    () => sellers?.find((seller) => seller.id === sellerId) ?? mySeller.data ?? null,
    [sellers, sellerId, mySeller.data]
  );

  // Calculate totals (subtotal, tax, total)
  const totals = useMemo(() => {
    const subtotal = quantity * unitPrice;
    const tax = subtotal * 0; // 0% IVA as per spec
    const total = subtotal + tax;

    return {
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
    };
  }, [quantity, unitPrice]);

  // Handle product selection
  const handleProductSelect = (productId: string | undefined) => {
    if (!productId) {
      setSelectedProduct(null);
      // reset, not setValue: it disables the charge without showing errors.
      form.reset({ ...form.getValues(), productId: '', unitPrice: 0 });
      return;
    }

    // Find product from loaded products
    const product = products?.find((p) => p.id === productId);

    if (!product) {
      toast.error('Producto no encontrado');
      return;
    }

    // Check if product has stock
    if (product.currentStock <= 0 && stockCapped) {
      toast.error('Producto sin stock disponible');
      return;
    }

    // Set product details
    setSelectedProduct({
      id: product.id,
      name: product.name,
      price: product.salePrice,
      stock: product.currentStock,
      image: product.image,
      sku: product.sku,
      unitMeasure: product.unitMeasure,
      volume: product.volume,
      alcoholGrade: product.alcoholGrade,
      size: product.size,
      color: product.color,
    });

    // Update form values
    form.setValue('productId', product.id, { shouldValidate: true });
    form.setValue('unitPrice', product.salePrice, { shouldValidate: true });

    // Show warning if stock is low
    if (product.currentStock <= 5) {
      toast.warning(`Stock bajo: Solo quedan ${product.currentStock} unidades`);
    }
  };

  // Handle quantity increment
  const handleIncrement = () => {
    const currentQuantity = form.getValues('quantity');
    const next = currentQuantity + 1;
    form.setValue('quantity', stockCapped ? Math.min(next, availableStock ?? 999) : next);
  };

  // Handle quantity decrement
  const handleDecrement = () => {
    const currentQuantity = form.getValues('quantity');
    const newQuantity = Math.max(currentQuantity - 1, 1);
    form.setValue('quantity', newQuantity);
  };

  // An administrator, after another till sold units first: lower the quantity or
  // drop the product. The dialog stays open, with the same store and seller.
  const handleStockRejection = (data: QuickSaleFormData, shortages: StockShortage[]) => {
    const { cart, message } = adjustCartToStock({ lines: [data] }, shortages);
    const [line] = cart.lines;
    if (line) {
      form.setValue('quantity', line.quantity, { shouldValidate: true });
    } else {
      setSelectedProduct(null);
      form.reset({ storeId: data.storeId, productId: '', quantity: 1, unitPrice: 0 });
    }
    toast.error(message, STOCK_REJECTION_NOTICE);
  };

  const createAndClose = async (sale: CreateSaleInput) => {
    await createSaleMutation.mutateAsync(sale);
    toast.success('Venta registrada exitosamente');
    onOpenChange(false);
    onSuccess?.();
  };

  const showSaleError = (error: unknown) => {
    console.error('Error creating quick sale:', error);
    toast.error(
      error instanceof Error
        ? error.message
        : 'Error al registrar la venta. Por favor, intente nuevamente.'
    );
  };

  const approveShortSale = async () => {
    if (!toApprove) return;
    try {
      await createAndClose({ ...toApprove.sale, approveWithoutStock: true });
    } catch (error) {
      showSaleError(error);
    }
    setToApprove(null);
  };

  // Handle form submission
  const onSubmit = async (data: QuickSaleFormData) => {
    try {
      // 1. Get CASH payment method ID
      const cashPaymentMethod = paymentMethods?.find(
        (pm) => pm.type === 'CASH' && pm.isActive && !pm.isDeleted
      );

      if (!cashPaymentMethod) {
        toast.error(
          'No se encontró el método de pago en efectivo. Por favor, configúrelo primero.'
        );
        return;
      }

      // 2. Validate user and the attributed seller
      if (!user?.id) {
        toast.error('Usuario no identificado');
        return;
      }
      if (!sellerId) {
        toast.error('No hay un vendedor para atribuir la venta');
        return;
      }

      // 3. Build the payload
      const payload = {
        saleData: {
          storeId: data.storeId,
          sellerId,
          customerId: null,
          saleDate: new Date(),
          status: 'PAID' as const,
          dueDate: null,
          notes: 'Venta rápida',
        },
        saleItems: [
          {
            productId: data.productId,
            unitMeasureId: null,
            quantity: data.quantity,
            unitPrice: data.unitPrice,
          },
        ],
        salePayments: [
          {
            paymentMethodId: cashPaymentMethod.id,
            amount: totals.total,
            paymentDate: new Date(),
            reference: null,
            notes: null,
          },
        ],
      };

      // 4. Create the sale; short of stock, the owner decides in the popup
      try {
        await createAndClose(payload);
      } catch (error) {
        if (!(error instanceof SaleStockError)) throw error;
        if (stockCapped) {
          handleStockRejection(data, error.shortages);
        } else {
          setToApprove({ sale: payload, shortages: error.shortages });
        }
      }
    } catch (error) {
      showSaleError(error);
    }
  };

  // Reset form when modal closes
  useEffect(() => {
    if (!open) {
      form.reset({
        storeId: defaultStoreId,
        productId: '',
        quantity: 1,
        unitPrice: 0,
      });
      setSellerId(openShift.data?.lastSellerId ?? mySeller.data?.id ?? '');
      setSelectedProduct(null);
    }
  }, [open, form, defaultStoreId, mySeller.data?.id, openShift.data?.lastSellerId]);

  // The open shift may load after the dialog is already open.
  useEffect(() => {
    if (open && shiftStoreId) form.setValue('storeId', shiftStoreId);
  }, [open, form, shiftStoreId]);

  // Current date/time formatted for display
  const currentDateTime = format(new Date(), 'dd/MM/yyyy HH:mm', {
    locale: es,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        {/* Header Section */}
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconBolt className="h-5 w-5 text-primary" />
            Venta Rápida
          </DialogTitle>
          <DialogDescription>
            Registra una venta al contado de forma rápida
          </DialogDescription>
          {openShift.data?.shift.status === 'CLOSING' ? (
            <p className="text-destructive text-xs">
              Este turno está en cierre: termina de cerrarlo y abre otro para vender.
            </p>
          ) : openShift.data?.shift ? (
            <p className="text-muted-foreground text-xs">
              Turno abierto: {openShift.data.shift.cashRegister.name} ·{' '}
              {openShift.data.shift.cashRegister.store.name}
            </p>
          ) : (
            <p className="text-destructive text-xs">Abre un turno antes de vender.</p>
          )}
        </DialogHeader>

        {/* Form */}
        {/* min-w-0: the dialog is a grid, no row may widen it past the screen (#264) */}
        <form onSubmit={form.handleSubmit(onSubmit)} className="min-w-0 space-y-4">
          {/* Read-Only Information Section */}
          <div className="space-y-3">
            {/* Store Field - Selector for OWNER without storeId, Badge for others */}
            {showStoreSelector ? (
              <div className="space-y-2">
                <Label
                  htmlFor="store-select"
                  className="flex items-center gap-1"
                >
                  <IconBuildingStore className="h-4 w-4" />
                  Tienda
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={form.watch('storeId')}
                  onValueChange={(value) =>
                    form.setValue('storeId', value, { shouldValidate: true })
                  }
                  disabled={isLoadingStores}
                >
                  <SelectTrigger
                    id="store-select"
                    className="w-full"
                    aria-label="Seleccionar tienda"
                    aria-required="true"
                  >
                    <SelectValue
                      placeholder={
                        isLoadingStores
                          ? 'Cargando tiendas...'
                          : 'Selecciona una tienda'
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {stores?.map((store) => (
                      <SelectItem key={store.id} value={store.id}>
                        {store.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.storeId && (
                  <p className="text-sm text-destructive">
                    {form.formState.errors.storeId.message}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="flex items-center gap-1 text-muted-foreground">
                  <IconBuildingStore className="h-4 w-4" />
                  Tienda
                </Label>
                <div className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
                  <IconBuildingStore className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{storeName}</span>
                </div>
              </div>
            )}

            {/* Date and Status Row */}
            <div className="grid grid-cols-2 gap-3">
              {/* Current Date */}
              <div className="space-y-2">
                <Label className="flex items-center gap-1 text-muted-foreground">
                  <IconCalendar className="h-4 w-4" />
                  Fecha
                </Label>
                <div className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
                  <span className="text-sm">{currentDateTime}</span>
                </div>
              </div>

              {/* Status Badge */}
              <div className="space-y-2">
                <Label className="text-muted-foreground">Estado</Label>
                <div className="flex items-center">
                  <Badge
                    variant="outline"
                    className="bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800"
                  >
                    <IconCheck className="h-3 w-3 mr-1" />
                    Pagada
                  </Badge>
                </div>
              </div>
            </div>

            {/* Payment Method Badge */}
            <div className="space-y-2">
              <Label className="text-muted-foreground">Método de Pago</Label>
              <div className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
                <IconCash className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Efectivo</span>
              </div>
            </div>
          </div>

          <Separator />

          {/* Editable Fields Section */}
          <div className="space-y-4">
            {/* Product Search */}
            <div className="space-y-2">
              <ProductFilterCombobox
                selectedProductId={productId}
                screen="sale"
                onProductSelect={handleProductSelect}
                className="w-full"
              />
              {form.formState.errors.productId && (
                <p className="text-sm text-destructive">
                  {form.formState.errors.productId.message}
                </p>
              )}
              {/* Product information display */}
              {selectedProduct && (
                <div
                  className={cn(
                    'p-3 bg-muted/50 border rounded-md space-y-2',
                    left !== undefined && 'border-amber-500'
                  )}
                >
                  <div className="flex items-start gap-3">
                    {selectedProduct.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selectedProduct.image}
                        alt={selectedProduct.name}
                        className="size-12 rounded-md object-cover shrink-0"
                      />
                    )}
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium text-sm">
                        {selectedProduct.name}
                      </span>
                      {left !== undefined && <StockLeftBadge left={left} />}
                      {/* Información adicional de producto */}
                      <div className="flex flex-wrap gap-1 mt-1">
                        {selectedProduct.unitMeasure && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-muted rounded text-xs font-medium">
                            📦 {selectedProduct.unitMeasure.abbreviation}
                          </span>
                        )}
                        {/* Campos para LICORERAS */}
                        {businessType === 'liquor_store' && (
                          <>
                            {selectedProduct.volume && (
                              <span className="text-xs text-muted-foreground">
                                {selectedProduct.volume}ml
                              </span>
                            )}
                            {selectedProduct.alcoholGrade && (
                              <span className="text-xs text-muted-foreground">
                                {selectedProduct.alcoholGrade}% Vol.
                              </span>
                            )}
                          </>
                        )}
                        {/* Campos para ZAPATERÍAS */}
                        {businessType === 'shoe_store' && (
                          <>
                            {selectedProduct.size && (
                              <span className="text-xs text-muted-foreground">
                                Talla: {selectedProduct.size}
                              </span>
                            )}
                            {selectedProduct.color && (
                              <span className="text-xs text-muted-foreground">
                                {selectedProduct.color}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  {/* Stock warning */}
                  {availableStock !== null && availableStock <= 5 && (
                    <div className="flex items-start gap-2 p-2 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md">
                      <IconPackage className="h-4 w-4 text-yellow-600 dark:text-yellow-400 mt-0.5 shrink-0" />
                      <p className="text-xs text-yellow-800 dark:text-yellow-200">
                        Stock bajo. Solo quedan {availableStock} unidades
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quantity and Unit Price Row */}
            <div className="grid grid-cols-2 gap-3">
              {/* Quantity Input with Spinners */}
              <div className="space-y-2">
                <Label htmlFor="quantity" className="flex items-center gap-1">
                  Cantidad
                  <span className="text-destructive">*</span>
                </Label>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleDecrement}
                    disabled={quantity <= 1}
                    className="h-9 w-9 shrink-0"
                    aria-label="Disminuir cantidad"
                  >
                    <IconMinus className="h-4 w-4" />
                  </Button>
                  <Input
                    id="quantity"
                    type="number"
                    min={1}
                    {...form.register('quantity', { valueAsNumber: true })}
                    className="text-center"
                    aria-label="Cantidad de productos"
                    aria-required="true"
                    aria-describedby={
                      form.formState.errors.quantity
                        ? 'quantity-error'
                        : undefined
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleIncrement}
                    disabled={
                      stockCapped && availableStock !== null && quantity >= availableStock
                    }
                    className="h-9 w-9 shrink-0"
                    aria-label="Aumentar cantidad"
                  >
                    <IconPlus className="h-4 w-4" />
                  </Button>
                </div>
                {form.formState.errors.quantity && (
                  <p id="quantity-error" className="text-sm text-destructive">
                    {form.formState.errors.quantity.message}
                  </p>
                )}
              </div>

              {/* Unit Price Input */}
              <div className="space-y-2">
                <Label htmlFor="unitPrice" className="flex items-center gap-1">
                  Precio Unitario
                  <span className="text-destructive">*</span>
                </Label>
                <NumericFormat
                  id="unitPrice"
                  value={moneyInputValue(unitPrice)}
                  onValueChange={(values: NumberFormatValues, { event }) => {
                    // Also fires when the form changes the value (no event):
                    // validating then would mark an emptied form as wrong (#254).
                    if (!event) return;
                    form.setValue('unitPrice', values.floatValue ?? 0, {
                      shouldValidate: true,
                    });
                  }}
                  customInput={Input}
                  placeholder="$ 0"
                  prefix="$ "
                  {...moneyInputProps}
                  decimalScale={2}
                  allowNegative={false}
                  className="w-full"
                  disabled={priceLocked}
                  title={priceLocked ? 'Solo el propietario puede cambiar el precio' : undefined}
                  aria-label="Precio unitario del producto"
                  aria-required="true"
                  aria-describedby={
                    form.formState.errors.unitPrice
                      ? 'unitPrice-error'
                      : undefined
                  }
                />
                {form.formState.errors.unitPrice && (
                  <p id="unitPrice-error" className="text-sm text-destructive">
                    {form.formState.errors.unitPrice.message}
                  </p>
                )}
              </div>
            </div>
          </div>

          <Separator />

          {/* Totals Section */}
          <div className="rounded-md border bg-muted/30 p-4 space-y-2">
            <h3 className="text-sm font-semibold mb-3">Resumen de Totales</h3>

            {/* Subtotal */}
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Subtotal:</span>
              <span className="font-medium">
                {formatCurrency(totals.subtotal)}
              </span>
            </div>

            {/* IVA */}
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>IVA (0%):</span>
              <span>
                {formatCurrency(totals.tax)}
              </span>
            </div>

            <Separator />

            {/* Total + compact seller chip (#75): own seller by default */}
            {/* On a phone the chip goes under the amount: side by side they do not fit. */}
            <div className="flex items-start justify-between gap-2 text-lg font-bold sm:items-center">
              <span>Total:</span>
              <div className="flex min-w-0 flex-col-reverse items-end gap-2 sm:flex-row sm:items-center">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 max-w-full shrink gap-1 text-xs font-normal"
                      disabled={isLoadingSellers || mySeller.isError}
                      title="Cambiar el vendedor de esta venta"
                    >
                      <IconUser className="h-3.5 w-3.5" />
                      <span className="truncate">
                        Vendedor: {selectedSeller?.name ?? 'Sin asignar'}
                      </span>
                      <IconChevronDown className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-60 overflow-y-auto">
                    {sellers?.map((seller) => (
                      <DropdownMenuItem
                        key={seller.id}
                        onSelect={() => setSellerId(seller.id)}
                        className="justify-between gap-2"
                      >
                        {seller.name}
                        {seller.id === sellerId && <IconCheck className="h-4 w-4" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <span className="text-primary">
                  {formatCurrency(totals.total)}
                </span>
              </div>
            </div>
            {mySeller.isError && (
              <p className="text-xs text-destructive">{mySeller.error.message}</p>
            )}
          </div>

          {/* Footer Actions */}
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 sm:flex-none"
              disabled={
                form.formState.isSubmitting || createSaleMutation.isPending
              }
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                !form.formState.isValid ||
                !sellerId ||
                mySeller.isLoading ||
                mySeller.isError ||
                form.formState.isSubmitting ||
                createSaleMutation.isPending ||
                isLoadingPaymentMethods
              }
              className="flex-1 sm:flex-none"
            >
              {form.formState.isSubmitting || createSaleMutation.isPending ? (
                <>
                  <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                  Registrando...
                </>
              ) : (
                <>
                  <IconCheck className="h-4 w-4 mr-2" />
                  Registrar Venta
                </>
              )}
            </Button>
          </DialogFooter>
        </form>

        <StockApprovalDialog
          shortages={toApprove?.shortages ?? null}
          approving={createSaleMutation.isPending}
          onApprove={() => void approveShortSale()}
          onReject={() => setToApprove(null)}
        />
      </DialogContent>
    </Dialog>
  );
}
