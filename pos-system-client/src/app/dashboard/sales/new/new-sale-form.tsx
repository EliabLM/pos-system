'use client';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useForm, Control } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  IconArrowLeft,
  IconTrash,
  IconX,
  IconPlus,
  IconSearch,
  IconShoppingCart,
  IconCreditCard,
  IconFileInvoice,
  IconCalendar,
  IconAlertCircle,
  IconCheck,
  IconUserHeart,
  IconUser,
} from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import Image from 'next/image';
import { NumberFormatValues, NumericFormat } from 'react-number-format';
import { moneyInputProps, moneyInputValue } from '@/lib/money-input';
import { parseLocalDateTime, formatDateTimeLocal } from '@/lib/date-utils';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';

import { useStore } from '@/store';
import { useStores } from '@/hooks/useStores';
import { useActiveProducts } from '@/hooks/useProducts';
import { useActivePaymentMethods } from '@/hooks/usePaymentMethods';
import { SaleStockError, useCreateSale } from '@/hooks/useSales';
import type { CreateSaleInput } from '@/actions/sale/sale.schemas';
import { useActiveSellers } from '@/hooks/useSellers';
import type { Product, UnitMeasure } from '@pos/core/prisma/browser';
import type { Serialized, StockShortage } from '@/interfaces';
import { missingLabel, shortLines } from '@/lib/sale-cart';
import { StockApprovalDialog } from '@/components/stock-approval-dialog';
import { useRequestSaleApproval } from '@/hooks/usePendingSales';
import { StockLeftBadge } from '@/components/stock-left-badge';
import { cn } from '@/lib/utils';
import { isAdmin } from '@/lib/rbac';
import { useBusinessType } from '@/hooks/useSystemConfig';
import { useMyOpenShift } from '@/hooks/useShifts';
import { useSaleStore } from '@/hooks/useSaleStore';

import { CustomerCombobox } from './features/customer-combobox';
import { CreateCustomerDialog } from './features/create-customer-dialog';

// Tipo extendido de Product con relaciones
type ProductWithRelations = Omit<Serialized<Product>, 'costPrice' | 'deletedAt'> & {
  unitMeasure?: UnitMeasure | null;
  brand?: { id: string; name: string } | null;
  category?: { id: string; name: string } | null;
};

// Mapeo de estados en español
const SALE_STATUS_LABELS: Record<string, string> = {
  PAID: 'Pagado',
  PENDING: 'Pendiente',
};

// Esquema de validación con Yup
const schema = yup.object().shape({
  store: yup
    .string()
    .required('La tienda es requerida')
    .min(1, 'Debes seleccionar una tienda'),
  seller: yup
    .string()
    .required('El vendedor es requerido')
    .min(1, 'Debes seleccionar un vendedor'),
  saleDate: yup
    .string()
    .required('La fecha de venta es requerida')
    .test('is-valid-date', 'Fecha inválida', (value) => {
      if (!value) return false;
      const date = new Date(value);
      return !isNaN(date.getTime());
    })
    .test('not-future', 'La fecha no puede ser futura', (value) => {
      if (!value) return false;
      const date = new Date(value);
      const now = new Date();
      return date <= now;
    }),
  status: yup
    .string()
    .oneOf(['PAID', 'PENDING'], 'Estado inválido')
    .required('El estado es requerido'),
  dueDate: yup
    .string()
    .nullable()
    .when('status', {
      is: 'PENDING',
      then: (schema) =>
        schema
          .required(
            'La fecha de vencimiento es requerida para ventas pendientes'
          )
          .test('is-valid-date', 'Fecha inválida', (value) => {
            if (!value) return false;
            const date = new Date(value);
            return !isNaN(date.getTime());
          })
          .test(
            'is-future',
            'La fecha de vencimiento debe ser futura',
            (value) => {
              if (!value) return true;
              const date = new Date(value);
              const now = new Date();
              return date > now;
            }
          ),
      otherwise: (schema) => schema.nullable().notRequired(),
    }),
  notes: yup.string().nullable().notRequired().defined(),
});

type SaleFormData = yup.InferType<typeof schema>;

// Tipos locales para el formulario
interface SelectedProduct {
  productId: string;
  product: ProductWithRelations;
  quantity: number;
  unitPrice: number;
  unitMeasureId: string | null;
  subtotal: number;
}

interface PaymentEntry {
  paymentMethodId: string;
  paymentMethodName: string;
  amount: number;
}

export const NewSaleForm = () => {
  const router = useRouter();
  const stores = useStores();
  const user = useStore((state) => state.user);
  const userRole = user?.role || '';
  const activePaymentMethods = useActivePaymentMethods();
  // «Crédito» is not a payment: the server rejects it, so it is not offered.
  // A venta a crédito is said with its status.
  const selectableMethods = useMemo(
    () => activePaymentMethods.data?.filter((method) => method.type !== 'CREDIT'),
    [activePaymentMethods.data]
  );
  const sellers = useActiveSellers();
  const createSaleMutation = useCreateSale();
  const requestApproval = useRequestSaleApproval();
  // Short of stock, an administrator sends the sale for approval (#326) and the
  // owner approves it on the spot (#328).
  const mayAsk = isAdmin(userRole);
  // The sale the server rejected for stock, while the owner decides.
  const [toApprove, setToApprove] = useState<{ sale: CreateSaleInput; shortages: StockShortage[] } | null>(
    null
  );
  const openShift = useMyOpenShift();
  const { data: businessType } = useBusinessType();

  // Estado para productos seleccionados y pagos
  const [selectedProducts, setSelectedProducts] = useState<SelectedProduct[]>(
    []
  );
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');

  // Estado para cliente
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );
  const [createCustomerDialogOpen, setCreateCustomerDialogOpen] =
    useState(false);

  const products = useActiveProducts({ search: debouncedSearchTerm }, { screen: 'sale' });
  // The cart reads the latest stock from the whole catalog: a search hides the
  // rest. Without a search term both share one query.
  const catalog = useActiveProducts({ search: '' }, { screen: 'sale' });
  const latestStock = useMemo(
    () => new Map(catalog.data?.map(({ id, currentStock }) => [id, currentStock])),
    [catalog.data]
  );
  const stockOf = ({ productId, product }: SelectedProduct) =>
    latestStock.get(productId) ?? product.currentStock;
  const leftOfShortLines = shortLines(selectedProducts, latestStock);
  const needsApproval = mayAsk && leftOfShortLines.size > 0;
  const submitting = createSaleMutation.isPending || requestApproval.isPending;

  const { defaultStoreId } = useSaleStore();

  const form = useForm({
    resolver: yupResolver(schema),
    criteriaMode: 'firstError' as const,
    defaultValues: {
      store: defaultStoreId,
      seller: '',
      saleDate: formatDateTimeLocal(new Date()),
      status: 'PAID' as const,
      dueDate: null as string | null,
      notes: null as string | null,
    },
    mode: 'all' as const,
    reValidateMode: 'onChange' as const,
  });

  // #77: preselect the last seller used in the open shift.
  useEffect(() => {
    const preferredSeller = openShift.data?.lastSellerId;
    if (preferredSeller && !form.getValues('seller')) {
      form.setValue('seller', preferredSeller, { shouldValidate: true });
    }
  }, [openShift.data?.lastSellerId, form]);

  // Solo cuenta el dinero cobrado: un pago en 0 no se envía
  const collectedPayments = useMemo(
    () => payments.filter((payment) => payment.amount > 0),
    [payments]
  );

  // Cálculo de totales
  const totals = useMemo(() => {
    const subtotal = selectedProducts.reduce(
      (sum, item) => sum + item.subtotal,
      0
    );
    const totalPayments = collectedPayments.reduce(
      (sum, payment) => sum + payment.amount,
      0
    );
    const remaining = subtotal - totalPayments;

    return { subtotal, totalPayments, remaining };
  }, [selectedProducts, collectedPayments]);

  // Agregar producto seleccionado
  const handleAddProduct = (product: ProductWithRelations) => {
    const existing = selectedProducts.find((p) => p.productId === product.id);

    if (existing) {
      toast.info(
        `${product.name} ya está agregado. Modifica la cantidad si deseas.`
      );
      return;
    }

    const newProduct: SelectedProduct = {
      productId: product.id,
      product,
      quantity: 1,
      unitPrice: product.salePrice,
      unitMeasureId: product.unitMeasureId ?? null,
      subtotal: product.salePrice,
    };

    setSelectedProducts((prev) => [...prev, newProduct]);
    setSearchTerm('');
    toast.success(`${product.name} agregado a la venta`);
  };

  // Actualizar cantidad de producto
  const handleUpdateQuantity = (productId: string, newQuantity: number) => {
    setSelectedProducts((prev) =>
      prev.map((item) => {
        if (item.productId === productId) {
          const quantity = Math.max(1, newQuantity);
          return {
            ...item,
            quantity,
            subtotal: quantity * item.unitPrice,
          };
        }
        return item;
      })
    );
  };

  // Actualizar precio unitario
  const handleUpdatePrice = (productId: string, newPrice: number) => {
    setSelectedProducts((prev) =>
      prev.map((item) => {
        if (item.productId === productId) {
          const unitPrice = Math.max(0, newPrice);
          return {
            ...item,
            unitPrice,
            subtotal: item.quantity * unitPrice,
          };
        }
        return item;
      })
    );
  };

  // Eliminar producto
  const handleRemoveProduct = (productId: string) => {
    setSelectedProducts((prev) =>
      prev.filter((item) => item.productId !== productId)
    );
  };

  // Agregar pago
  const handleAddPayment = () => {
    if (!selectableMethods || selectableMethods.length === 0) {
      toast.error('No hay métodos de pago disponibles');
      return;
    }

    const firstPaymentMethod = selectableMethods[0];
    const newPayment: PaymentEntry = {
      paymentMethodId: firstPaymentMethod.id,
      paymentMethodName: firstPaymentMethod.name,
      amount: Math.max(0, totals.remaining),
    };

    setPayments((prev) => [...prev, newPayment]);
  };

  // Actualizar pago
  const handleUpdatePayment = (
    index: number,
    field: 'paymentMethodId' | 'amount',
    value: string | number
  ) => {
    setPayments((prev) =>
      prev.map((payment, i) => {
        if (i === index) {
          if (field === 'paymentMethodId') {
            const method = selectableMethods?.find((m) => m.id === value);
            return {
              ...payment,
              paymentMethodId: value as string,
              paymentMethodName: method?.name ?? '',
            };
          } else {
            return {
              ...payment,
              amount: Math.max(0, Number(value)),
            };
          }
        }
        return payment;
      })
    );
  };

  // Eliminar pago
  const handleRemovePayment = (index: number) => {
    setPayments((prev) => prev.filter((_, i) => i !== index));
  };

  // Handler para cuando se crea un nuevo cliente
  const handleCustomerCreated = (customerId: string) => {
    setSelectedCustomerId(customerId);
    toast.success('Cliente seleccionado para esta venta');
  };

  const createAndLeave = async (sale: CreateSaleInput) => {
    await createSaleMutation.mutateAsync(sale);
    toast.success('Venta creada exitosamente');
    router.push('/dashboard/sales');
  };

  const approveShortSale = async () => {
    if (!toApprove) return;
    try {
      await createAndLeave({ ...toApprove.sale, approveWithoutStock: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al crear la venta');
    }
    setToApprove(null);
  };

  // Submit del formulario
  const onSubmit = async (data: SaleFormData) => {
    if (selectedProducts.length === 0) {
      toast.error('Debes agregar al menos un producto a la venta');
      return;
    }

    if (!user) {
      toast.error('Usuario no autenticado');
      return;
    }

    // Pagada: los pagos suman el total. Pendiente: pueden sumar menos, nunca más.
    if (data.status === 'PENDING' && totals.remaining < 0) {
      toast.error('El total de pagos excede el total de la venta');
      return;
    }
    if (data.status === 'PAID') {
      if (totals.remaining !== 0) {
        toast.error(
          totals.remaining > 0
            ? `Falta agregar ${new Intl.NumberFormat('es-CO', {
                style: 'currency',
                currency: 'COP',
              }).format(totals.remaining)} en pagos`
            : 'El total de pagos excede el total de la venta'
        );
        return;
      }
    }

    try {
      const saleItems = selectedProducts.map((item) => ({
        productId: item.productId,
        unitMeasureId: item.unitMeasureId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      }));

      const salePayments = collectedPayments.map((payment) => ({
        paymentMethodId: payment.paymentMethodId,
        amount: payment.amount,
        reference: null,
        notes: null,
        paymentDate: new Date(),
      }));

      if (needsApproval) {
        await requestApproval.mutateAsync({
          saleData: {
            storeId: data.store,
            sellerId: data.seller,
            customerId: selectedCustomerId,
            status: data.status as 'PAID' | 'PENDING',
            dueDate:
              data.status === 'PENDING' && data.dueDate
                ? parseLocalDateTime(data.dueDate + 'T00:00')
                : null,
            notes: data.notes || null,
          },
          saleItems,
          salePayments: salePayments.length > 0 ? salePayments : undefined,
        });
        toast.success('Venta enviada para aprobación', {
          description: 'No cobres ni entregues los productos hasta que el propietario la apruebe.',
        });
        router.push('/dashboard/sales');
        return;
      }

      const sale: CreateSaleInput = {
        saleData: {
          storeId: data.store,
          sellerId: data.seller,
          customerId: selectedCustomerId,
          status: data.status as 'PAID' | 'PENDING',
          saleDate: parseLocalDateTime(data.saleDate),
          dueDate:
            data.status === 'PENDING' && data.dueDate
              ? parseLocalDateTime(data.dueDate + 'T00:00')
              : null,
          notes: data.notes || null,
        },
        saleItems,
        salePayments: salePayments.length > 0 ? salePayments : undefined,
      };

      try {
        await createAndLeave(sale);
      } catch (error) {
        if (!(error instanceof SaleStockError)) throw error;
        // The cart stays as it is: the administrator, with the stock read again,
        // may send it for approval; the owner decides in the popup.
        if (mayAsk) {
          toast.error('No hay stock suficiente: revisa lo que falta y envía la venta para aprobación', {
            duration: 10_000,
          });
        } else {
          setToApprove({ sale, shortages: error.shortages });
        }
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Error al crear la venta'
      );
    }
  };

  // Efectos
  // The user or the open shift may load after the form mounts.
  useEffect(() => {
    if (defaultStoreId) form.setValue('store', defaultStoreId);
  }, [defaultStoreId, form]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 400);

    return () => {
      clearTimeout(timer);
    };
  }, [searchTerm]);

  // Agregar método de pago "Efectivo" por defecto cuando se carguen los métodos de pago
  useEffect(() => {
    if (
      selectableMethods &&
      selectableMethods.length > 0 &&
      payments.length === 0
    ) {
      // Buscar método de pago "Efectivo"
      const efectivo = selectableMethods.find(
        (method) => method.name.toLowerCase() === 'efectivo'
      );

      // Si existe "Efectivo", usarlo; si no, usar el primer método disponible
      const defaultPaymentMethod = efectivo || selectableMethods[0];

      setPayments([
        {
          paymentMethodId: defaultPaymentMethod.id,
          paymentMethodName: defaultPaymentMethod.name,
          amount: 0,
        },
      ]);
    }
  }, [selectableMethods, payments.length]);

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="w-full max-w-7xl mx-auto p-4 md:p-6 space-y-6"
      >
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Link
            href={'/dashboard/sales'}
            className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Volver a la lista de ventas"
          >
            <IconArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex items-center gap-2">
            <IconFileInvoice className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-semibold">Crear Nueva Factura</h1>
          </div>
        </div>

        {!openShift.isLoading && !openShift.data?.shift && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            Abre un turno antes de vender: toda venta pertenece a un turno.
          </div>
        )}
        {openShift.data?.shift.status === 'CLOSING' ? (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            Este turno está en cierre: termina de cerrarlo en Turnos y abre otro para vender.
          </div>
        ) : openShift.data?.shift && (
          <p className="text-muted-foreground text-sm">
            Turno abierto: {openShift.data.shift.cashRegister.name} ·{' '}
            {openShift.data.shift.cashRegister.store.name}
          </p>
        )}

        {/* Invoice Details Section */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <IconFileInvoice className="h-5 w-5 text-primary" />
              Información de la Factura
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <FormField
                control={form.control as unknown as Control<SaleFormData>}
                name="store"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center gap-1">
                      Tienda
                      <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={isAdmin(userRole)}
                    >
                      <FormControl>
                        <SelectTrigger aria-label="Seleccionar tienda">
                          <SelectValue placeholder="Selecciona una tienda" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {stores.data?.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control as unknown as Control<SaleFormData>}
                name="seller"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center gap-1">
                      <IconUser className="h-4 w-4" />
                      Vendedor
                      <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      defaultValue={field.value ?? undefined}
                      disabled={sellers.isLoading}
                    >
                      <FormControl>
                        <SelectTrigger aria-label="Seleccionar vendedor">
                          <SelectValue
                            placeholder={
                              sellers.isLoading
                                ? 'Cargando vendedores...'
                                : 'Selecciona un vendedor'
                            }
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {sellers.data?.map((seller) => (
                          <SelectItem key={seller.id} value={seller.id}>
                            {seller.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                    {!sellers.isLoading && sellers.data?.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        No hay vendedores activos. Pide al propietario que cree uno.
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <FormField
                control={form.control as unknown as Control<SaleFormData>}
                name="saleDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center gap-1">
                      <IconCalendar className="h-4 w-4" />
                      Fecha de Venta
                      <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        id="saleDate"
                        type="datetime-local"
                        aria-label="Seleccionar fecha de venta"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control as unknown as Control<SaleFormData>}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="flex items-center gap-1">
                      Estado
                      <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      defaultValue={field.value ?? 'PAID'}
                    >
                      <FormControl>
                        <SelectTrigger aria-label="Seleccionar estado de la venta">
                          <SelectValue placeholder="Selecciona un estado" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="PAID">
                          <div className="flex items-center gap-2">
                            <IconCheck className="h-4 w-4 text-green-600" />
                            {SALE_STATUS_LABELS['PAID']}
                          </div>
                        </SelectItem>
                        <SelectItem value="PENDING">
                          <div className="flex items-center gap-2">
                            <IconAlertCircle className="h-4 w-4 text-yellow-600" />
                            {SALE_STATUS_LABELS['PENDING']}
                          </div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Conditional Due Date Field */}
              {form.watch('status') === 'PENDING' && (
                <FormField
                  control={form.control as unknown as Control<SaleFormData>}
                  name="dueDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center gap-1">
                        <IconCalendar className="h-4 w-4" />
                        Fecha de Vencimiento
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          id="dueDate"
                          type="date"
                          aria-label="Seleccionar fecha de vencimiento"
                          aria-required="true"
                          aria-describedby="dueDate-description"
                          {...field}
                          value={field.value ?? ''}
                        />
                      </FormControl>
                      <p
                        id="dueDate-description"
                        className="text-xs text-muted-foreground"
                      >
                        Fecha límite para el pago
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>
          </CardContent>
        </Card>

        {/* Customer Selection Section */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <IconUserHeart className="h-5 w-5 text-primary" />
              Cliente
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <CustomerCombobox
              value={selectedCustomerId}
              onValueChange={setSelectedCustomerId}
              onCreateClick={() => setCreateCustomerDialogOpen(true)}
            />
            {selectedCustomerId && (
              <div className="flex items-start gap-2 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg text-sm">
                <IconUserHeart className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                <p className="text-blue-900 dark:text-blue-100">
                  Esta venta se asociará con el cliente seleccionado. Puedes
                  cambiar o quitar el cliente en cualquier momento.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Products Section */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <IconShoppingCart className="h-5 w-5 text-primary" />
              Productos
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Product Search */}
            <div>
              <Label
                htmlFor="product-search"
                className="mb-2 flex items-center gap-1"
              >
                <IconSearch className="h-4 w-4" />
                Buscar Productos
              </Label>
              <div className="relative">
                <Input
                  id="product-search"
                  className="w-full pl-9"
                  placeholder="Buscar producto por nombre, código o SKU..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Buscar productos"
                  aria-describedby="search-hint"
                />
                <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              </div>
              <p
                id="search-hint"
                className="text-xs text-muted-foreground mt-1"
              >
                Escribe para buscar productos disponibles
              </p>

              {/* Search Loading State */}
              {products.isLoading && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground my-2">
                  <div className="h-4 w-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  Buscando productos...
                </div>
              )}

              {/* Search Results */}
              {!products.isLoading &&
                products.data &&
                products.data.length > 0 && (
                  <ScrollArea className="h-64 border rounded-lg mt-2 bg-muted/30">
                    <div
                      className="p-2 space-y-1"
                      role="list"
                      aria-label="Resultados de búsqueda"
                    >
                      {products.data.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => handleAddProduct(product)}
                          className="flex items-center justify-between gap-2 w-full p-3 hover:bg-muted rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
                          aria-label={`Agregar ${product.name} a la venta`}
                          role="listitem"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Image
                              className="rounded-md object-cover flex-shrink-0 border"
                              src={product.image ?? '/placeholder-product.png'}
                              alt=""
                              width={40}
                              height={40}
                            />
                            <div className="text-left min-w-0">
                              <p className="font-medium truncate">
                                {product.name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {/* Unidad de medida y campos específicos */}
                                {product.unitMeasure && (
                                  <span className="inline-flex items-center gap-1 mr-2 px-1.5 py-0.5 bg-muted rounded text-xs font-medium">
                                    📦 {product.unitMeasure.abbreviation}
                                  </span>
                                )}
                                {/* Campos para LICORERAS */}
                                {businessType === 'liquor_store' && (
                                  <>
                                    {product.volume && (
                                      <span className="mr-2">{product.volume}ml</span>
                                    )}
                                    {product.alcoholGrade && (
                                      <span className="mr-2">{product.alcoholGrade}% Vol.</span>
                                    )}
                                  </>
                                )}
                                {/* Campos para ZAPATERÍAS */}
                                {businessType === 'shoe_store' && (
                                  <>
                                    {product.size && (
                                      <span className="mr-2">Talla: {product.size}</span>
                                    )}
                                    {product.color && (
                                      <span className="mr-2">Color: {product.color}</span>
                                    )}
                                  </>
                                )}
                                {/* Stock */}
                                {product.currentStock > 0 ? (
                                  <span className="text-green-600">
                                    Stock: {product.currentStock}
                                  </span>
                                ) : (
                                  <span className="text-destructive">
                                    Sin stock
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 flex-shrink-0">
                            <span className="font-semibold text-sm">
                              {new Intl.NumberFormat('es-CO', {
                                style: 'currency',
                                currency: 'COP',
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 0,
                              }).format(product.salePrice)}
                            </span>
                            <IconPlus className="h-4 w-4 text-primary" />
                          </div>
                        </button>
                      ))}
                    </div>
                  </ScrollArea>
                )}

              {/* Empty State */}
              {!products.isLoading &&
                searchTerm &&
                products.data?.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <IconSearch className="h-12 w-12 mx-auto mb-2 opacity-40" />
                    <p className="text-sm">No se encontraron productos</p>
                    <p className="text-xs">
                      Intenta con otro término de búsqueda
                    </p>
                  </div>
                )}
            </div>

            {/* Selected Products List */}
            {selectedProducts.length > 0 ? (
              <div className="border-2 border-primary/20 rounded-lg p-4 bg-primary/5 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-semibold flex items-center gap-2">
                    <IconShoppingCart className="h-4 w-4" />
                    Productos Seleccionados ({selectedProducts.length})
                  </Label>
                  <span className="text-xs text-muted-foreground">
                    Total:{' '}
                    {new Intl.NumberFormat('es-CO', {
                      style: 'currency',
                      currency: 'COP',
                      minimumFractionDigits: 0,
                    }).format(totals.subtotal)}
                  </span>
                </div>
                <div className="space-y-2">
                  {selectedProducts.map((item, index) => {
                    const left = leftOfShortLines.get(item.productId);
                    return (
                      <div
                        key={item.productId}
                        className={cn(
                          'flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 bg-background rounded-lg border',
                          left !== undefined && 'border-amber-500'
                        )}
                      >
                        <Image
                          className="rounded-md object-cover flex-shrink-0 border"
                          src={item.product.image ?? '/placeholder-product.png'}
                          alt=""
                          width={50}
                          height={50}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">
                            {item.product.name}
                          </p>
                          {left !== undefined && <StockLeftBadge left={left} />}
                          {left !== undefined && (
                            <p className="text-xs font-medium text-destructive">
                              {missingLabel(item.quantity, left)}
                            </p>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {/* Unidad de medida */}
                            {item.product.unitMeasure && (
                              <span className="inline-flex items-center gap-1 mr-2 px-1.5 py-0.5 bg-muted rounded text-xs font-medium">
                                📦 {item.product.unitMeasure.abbreviation}
                              </span>
                            )}
                            {/* Campos para LICORERAS */}
                            {businessType === 'liquor_store' && (
                              <>
                                {item.product.volume && (
                                  <span className="mr-2">{item.product.volume}ml</span>
                                )}
                                {item.product.alcoholGrade && (
                                  <span className="mr-2">{item.product.alcoholGrade}% Vol.</span>
                                )}
                              </>
                            )}
                            {/* Campos para ZAPATERÍAS */}
                            {businessType === 'shoe_store' && (
                              <>
                                {item.product.size && (
                                  <span className="mr-2">Talla: {item.product.size}</span>
                                )}
                                {item.product.color && (
                                  <span className="mr-2">Color: {item.product.color}</span>
                                )}
                              </>
                            )}
                            {/* Stock */}
                            • Stock disponible: {stockOf(item)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                          <div className="flex flex-col gap-1 w-20">
                            <Label
                              htmlFor={`quantity-${index}`}
                              className="text-xs"
                            >
                              Cantidad
                            </Label>
                            <Input
                              id={`quantity-${index}`}
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) =>
                                handleUpdateQuantity(
                                  item.productId,
                                  Number(e.target.value)
                                )
                              }
                              className="w-20 h-9"
                              aria-label={`Cantidad de ${item.product.name}`}
                            />
                          </div>
                          <div className="flex flex-col gap-1 w-28">
                            <Label htmlFor={`price-${index}`} className="text-xs">
                              Precio Unit.
                            </Label>
                            <NumericFormat
                              id={`price-${index}`}
                              value={moneyInputValue(item.unitPrice)}
                              onValueChange={(values: NumberFormatValues) => {
                                handleUpdatePrice(
                                  item.productId,
                                  values.floatValue ?? 0
                                );
                              }}
                              customInput={Input}
                              placeholder="$0"
                              prefix="$"
                              {...moneyInputProps}
                              allowNegative={false}
                              className="w-28 h-9"
                              disabled={isAdmin(userRole)}
                              title={isAdmin(userRole) ? 'Solo el propietario puede cambiar el precio' : undefined}
                              aria-label={`Precio unitario de ${item.product.name}`}
                            />
                          </div>
                          <div className="flex flex-col gap-1 w-28">
                            <Label className="text-xs">Subtotal</Label>
                            <p className="font-semibold text-sm h-9 flex items-center">
                              {new Intl.NumberFormat('es-CO', {
                                style: 'currency',
                                currency: 'COP',
                                minimumFractionDigits: 0,
                              }).format(item.subtotal)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveProduct(item.productId)}
                            className="text-destructive hover:text-destructive hover:bg-destructive/10 h-9 w-9"
                            aria-label={`Eliminar ${item.product.name} de la venta`}
                          >
                            <IconTrash className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-center py-12 border-2 border-dashed rounded-lg text-muted-foreground">
                <IconShoppingCart className="h-16 w-16 mx-auto mb-3 opacity-40" />
                <p className="font-medium">No hay productos agregados</p>
                <p className="text-sm">
                  Busca y selecciona productos para agregar a la venta
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Payment Methods Section */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <IconCreditCard className="h-5 w-5 text-primary" />
              Métodos de Pago
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Payment List */}
            <div className="space-y-3">
              {payments.map((payment, index) => (
                <div
                  key={index}
                  className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 bg-muted/50 rounded-lg border"
                >
                  <div className="flex-1 w-full sm:w-auto">
                    <Label
                      htmlFor={`payment-method-${index}`}
                      className="text-xs mb-1 block"
                    >
                      Método de Pago
                    </Label>
                    <Select
                      value={payment.paymentMethodId}
                      onValueChange={(value) =>
                        handleUpdatePayment(index, 'paymentMethodId', value)
                      }
                    >
                      <SelectTrigger
                        id={`payment-method-${index}`}
                        className="w-full"
                        aria-label={`Método de pago ${index + 1}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {selectableMethods?.map((method) => (
                          <SelectItem key={method.id} value={method.id}>
                            {method.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="w-full sm:w-40">
                    <Label
                      htmlFor={`payment-amount-${index}`}
                      className="text-xs mb-1 block"
                    >
                      Monto
                    </Label>
                    <NumericFormat
                      id={`payment-amount-${index}`}
                      value={moneyInputValue(payment.amount)}
                      onValueChange={(values: NumberFormatValues) => {
                        handleUpdatePayment(
                          index,
                          'amount',
                          values.floatValue ?? 0
                        );
                      }}
                      customInput={Input}
                      placeholder="$0"
                      prefix="$"
                      {...moneyInputProps}
                      allowNegative={false}
                      className="w-full"
                      aria-label={`Monto para ${payment.paymentMethodName}`}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemovePayment(index)}
                    className="text-destructive hover:text-destructive hover:bg-destructive/10 self-end sm:self-center"
                    aria-label={`Eliminar método de pago ${payment.paymentMethodName}`}
                  >
                    <IconX className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>

            {/* Add Payment Button */}
            <Button
              type="button"
              variant="outline"
              onClick={handleAddPayment}
              disabled={
                !selectableMethods || selectableMethods.length === 0
              }
              className="w-full sm:w-auto"
            >
              <IconPlus className="h-4 w-4 mr-2" />
              Agregar Método de Pago
            </Button>

            {/* Payment Info/Help Text */}
            {form.watch('status') === 'PAID' && (
              <div className="flex items-start gap-2 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg text-sm">
                <IconAlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                <p className="text-blue-900 dark:text-blue-100">
                  Para ventas pagadas, el total de los pagos debe coincidir con
                  el total de la venta.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Summary Section */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Resumen y Finalizar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Notes Section */}
              <div className="space-y-2">
                <FormField
                  control={form.control as unknown as Control<SaleFormData>}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Notas Adicionales (Opcional)</FormLabel>
                      <FormControl>
                        <Textarea
                          id="notes"
                          placeholder="Agrega cualquier observación o nota sobre esta venta..."
                          rows={5}
                          {...field}
                          value={field.value ?? ''}
                          aria-label="Notas adicionales de la venta"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Totals Section */}
              <div className="space-y-4">
                {/* Status Badge */}
                <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                  <span className="text-sm font-medium">
                    Estado de la Venta:
                  </span>
                  <span
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                      form.watch('status') === 'PAID'
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                        : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                    }`}
                  >
                    {form.watch('status') === 'PAID' ? (
                      <IconCheck className="h-3.5 w-3.5" />
                    ) : (
                      <IconAlertCircle className="h-3.5 w-3.5" />
                    )}
                    {SALE_STATUS_LABELS[form.watch('status') ?? 'PAID']}
                  </span>
                </div>

                {/* Totals Breakdown */}
                <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal:</span>
                    <span className="font-medium">
                      {new Intl.NumberFormat('es-CO', {
                        style: 'currency',
                        currency: 'COP',
                        minimumFractionDigits: 0,
                      }).format(totals.subtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Total Pagos:</span>
                    <span className="font-medium">
                      {new Intl.NumberFormat('es-CO', {
                        style: 'currency',
                        currency: 'COP',
                        minimumFractionDigits: 0,
                      }).format(totals.totalPayments)}
                    </span>
                  </div>
                  <Separator />
                  <div
                    className={`flex justify-between text-lg font-bold ${
                      totals.remaining !== 0
                        ? 'text-destructive'
                        : 'text-green-600 dark:text-green-400'
                    }`}
                  >
                    <span>
                      {totals.remaining > 0 ? 'Saldo Pendiente:' : 'Total:'}
                    </span>
                    <span>
                      {new Intl.NumberFormat('es-CO', {
                        style: 'currency',
                        currency: 'COP',
                        minimumFractionDigits: 0,
                      }).format(Math.abs(totals.remaining))}
                    </span>
                  </div>
                </div>

                {/* Validation Warning */}
                {totals.remaining !== 0 && form.watch('status') === 'PAID' && (
                  <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-sm">
                    <IconAlertCircle className="h-4 w-4 text-destructive mt-0.5 flex-shrink-0" />
                    <p className="text-destructive">
                      {totals.remaining > 0
                        ? 'El total de pagos debe cubrir el monto de la venta para estado "Pagado".'
                        : 'El total de pagos excede el monto de la venta.'}
                    </p>
                  </div>
                )}

                {needsApproval && (
                  <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-sm">
                    <IconAlertCircle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                    <p>
                      No hay stock suficiente: el propietario debe aprobar esta venta. No se cobra ni se
                      entrega nada mientras espera.
                    </p>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <Button
                    type="submit"
                    disabled={submitting || selectedProducts.length === 0}
                    className="flex-1 h-11"
                    size="lg"
                  >
                    {submitting ? (
                      <>
                        <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                        {needsApproval ? 'Enviando...' : 'Creando Venta...'}
                      </>
                    ) : (
                      <>
                        <IconCheck className="h-5 w-5 mr-2" />
                        {needsApproval ? 'Enviar para aprobación' : 'Crear Factura'}
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      router.push('/dashboard/sales');
                    }}
                    disabled={submitting}
                    className="flex-1 sm:flex-none h-11"
                    size="lg"
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <StockApprovalDialog
          shortages={toApprove?.shortages ?? null}
          approving={createSaleMutation.isPending}
          onApprove={() => void approveShortSale()}
          onReject={() => setToApprove(null)}
        />

        {/* Create Customer Dialog */}
        <CreateCustomerDialog
          open={createCustomerDialogOpen}
          onOpenChange={setCreateCustomerDialogOpen}
          onCustomerCreated={handleCustomerCreated}
        />
      </form>
    </Form>
  );
};
