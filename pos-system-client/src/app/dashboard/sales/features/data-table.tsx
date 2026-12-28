'use client';

import * as React from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconCircleCheckFilled,
  IconLayoutColumns,
  IconAlertCircleFilled,
  IconClock,
  IconX,
} from '@tabler/icons-react';
import {
  ColumnFiltersState,
  flexRender,
  SortingState,
  useTable,
  ColumnVisibilityState,
} from '@tanstack/react-table';
import { features, type AppColumnDef, type AppRow } from '@/lib/table-features';
import { NumericFormat } from 'react-number-format';
import { RefreshCcw } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableMessageCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { SaleSummary } from '@pos/dto-types';
import { SaleActionComponent } from './action-component';
import { shownSaleStatus } from './sale-status';
import { formatBusinessDateTime } from '@/lib/date-utils';
import { dueDayText } from './overdue-summary';
import { writtenOffSaleText } from '../../accounts-receivable/features/written-off-list';

const getStatusBadge = (status: string) => {
  switch (status) {
    case 'PAID':
      return {
        icon: (
          <IconCircleCheckFilled
            className="fill-green-500 dark:fill-green-400"
            size={16}
          />
        ),
        label: 'Pagada',
        variant: 'outline' as const,
      };
    case 'PENDING':
      return {
        icon: <IconClock className="text-yellow-500" size={16} />,
        label: 'Pendiente',
        variant: 'secondary' as const,
      };
    case 'OVERDUE':
      return {
        icon: <IconAlertCircleFilled className="text-orange-500" size={16} />,
        label: 'Vencida',
        variant: 'destructive' as const,
      };
    case 'CANCELLED':
      return {
        icon: <IconX className="text-red-500" size={16} />,
        label: 'Cancelada',
        variant: 'outline' as const,
      };
    default:
      return {
        icon: null,
        label: status,
        variant: 'outline' as const,
      };
  }
};

const getColumns = (): AppColumnDef<SaleSummary>[] => {
  return [
    {
      id: 'select',
      header: ({ table }) => (
        <div className="flex items-center justify-center">
          <Checkbox
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && 'indeterminate')
            }
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(!!value)
            }
            aria-label="Seleccionar todos"
          />
        </div>
      ),
      cell: ({ row }) => (
        <div className="flex items-center justify-center">
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            aria-label="Seleccionar fila"
          />
        </div>
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      accessorKey: 'saleNumber',
      header: 'N° Venta',
      enableHiding: false,
      cell: ({ row }) => {
        const sale = row.original;
        return (
          <div className="flex flex-col">
            <span className="font-medium">{sale.saleNumber}</span>
            <span className="text-xs text-muted-foreground">
              {sale.store.name}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: 'seller',
      header: 'Vendedor',
      enableHiding: true,
      cell: ({ row }) => {
        const sale = row.original;

        return (
          <div className="flex flex-col">
            <span className="font-medium">{sale.seller.name}</span>
            <span className="text-xs text-muted-foreground">
              Registró: {sale.createdBy.name}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: 'total',
      header: 'Total',
      enableHiding: true,
      cell: ({ row }) => {
        const total = Number(row.original.total);
        const itemsCount = row.original.itemsCount;

        return (
          <div className="flex flex-col">
            <NumericFormat
              value={total}
              prefix="$"
              thousandSeparator="."
              decimalSeparator=","
              displayType="text"
              className="font-medium"
            />
            <span className="text-xs text-muted-foreground">
              {itemsCount} {itemsCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: 'saleDate',
      header: 'Fecha',
      enableHiding: true,
      cell: ({ row }) => {
        const saleDate = row.original.saleDate;
        const date = new Date(saleDate);

        return (
          <div className="flex flex-col">
            <span className="font-medium">
              {formatBusinessDateTime(date, 'shortDay')}
            </span>
            <span className="text-xs text-muted-foreground">
              {formatBusinessDateTime(date, 'time')}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: 'status',
      header: 'Estado',
      cell: ({ row }) => {
        const statusData = getStatusBadge(shownSaleStatus(row.original));

        return (
          <div className="flex flex-col items-start gap-1">
            {row.original.writeOff ? (
              <>
                <Badge
                  variant="secondary"
                  className="text-muted-foreground px-1.5"
                  data-testid="sale-written-off-badge"
                >
                  Saldo perdido
                </Badge>
                <span
                  className="text-xs text-muted-foreground"
                  data-testid="sale-written-off-text"
                >
                  {writtenOffSaleText(row.original.writeOff)}
                </span>
              </>
            ) : (
              <Badge
                variant={statusData.variant}
                className="text-muted-foreground px-1.5 gap-1"
              >
                {statusData.icon}
                {statusData.label}
              </Badge>
            )}
            {shownSaleStatus(row.original) === 'OVERDUE' && row.original.dueDate && (
              <span className="text-xs text-destructive">
                Debe{' '}
                <NumericFormat
                  value={Number(row.original.balance)}
                  prefix="$"
                  thousandSeparator="."
                  decimalSeparator=","
                  displayType="text"
                />{' '}
                · venció el {dueDayText(row.original.dueDate)}
              </span>
            )}
            {row.original.approvedWithoutStock && (
              <Badge variant="outline" className="text-muted-foreground px-1.5">
                Aprobada sin stock
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      id: 'actions',
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => {
        return (
          <div className="flex justify-end">
            <SaleActionComponent item={row.original} />
          </div>
        );
      },
      enableSorting: false,
      enableHiding: false,
    },
  ];
};

function DraggableRow({ row }: { row: AppRow<SaleSummary> }) {
  const { transform, transition, setNodeRef, isDragging } = useSortable({
    id: row.original.id ?? 0,
  });

  return (
    <TableRow
      data-state={row.getIsSelected() && 'selected'}
      data-dragging={isDragging}
      ref={setNodeRef}
      className="relative z-0 data-[dragging=true]:z-10 data-[dragging=true]:opacity-80"
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
    >
      {row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </TableCell>
      ))}
    </TableRow>
  );
}

export function DataTable({
  data,
  loading,
  filtered = false,
  filtersKey,
  showFilters,
  refreshing,
  onRefresh,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  data: SaleSummary[];
  loading: boolean;
  filtered?: boolean;
  filtersKey: string;
  showFilters: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] =
    React.useState<ColumnVisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  );
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: 'saleDate', desc: true },
  ]);
  const [pagination, setPagination] = React.useState({
    pageIndex: 0,
    pageSize: 10,
  });
  React.useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }, [filtersKey]);
  const sortableId = React.useId();
  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    useSensor(KeyboardSensor, {})
  );

  const dataIds = React.useMemo<UniqueIdentifier[]>(
    () => data?.map(({ id }) => id ?? 0) || [],
    [data]
  );

  const columns = React.useMemo(() => getColumns(), []);

  const table = useTable({
    features,
    data,
    columns,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      pagination,
    },
    getRowId: (row) => row.id?.toString() ?? '1',
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
  });

  const lastPageIndex = Math.max(table.getPageCount() - 1, 0);
  React.useEffect(() => {
    if (!loading && pagination.pageIndex > lastPageIndex) {
      setPagination((current) => ({ ...current, pageIndex: lastPageIndex }));
    }
  }, [loading, pagination.pageIndex, lastPageIndex]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active && over && active.id !== over.id) {
    }
  }

  return (
    <div className="w-full flex-col justify-start gap-6">
      <div className="flex items-center justify-end mb-4 ">
        <div className="flex items-center gap-2">
          {!showFilters && (
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={onRefresh}
              aria-label="Actualizar datos"
            >
              <RefreshCcw />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <IconLayoutColumns />
                <span className="hidden lg:inline">Personalizar columnas</span>
                <span className="lg:hidden">Columnas</span>
                <IconChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {table
                .getAllColumns()
                .filter(
                  (column) =>
                    typeof column.accessorFn !== 'undefined' &&
                    column.getCanHide()
                )
                .map((column) => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={(value) =>
                        column.toggleVisibility(!!value)
                      }
                    >
                      {column.columnDef.header?.toString()}
                    </DropdownMenuCheckboxItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="relative flex flex-col gap-4 overflow-auto">
        <div className="overflow-hidden rounded-lg border">
          <DndContext
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
            sensors={sensors}
            id={sortableId}
          >
            <Table loading={loading} refreshing={refreshing}>
              <TableHeader className="bg-muted sticky top-0 z-10">
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      return (
                        <TableHead key={header.id} colSpan={header.colSpan}>
                          {header.isPlaceholder
                            ? null
                            : flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody
                columns={table.getVisibleLeafColumns().length}
                className="**:data-[slot=table-cell]:first:w-8"
              >
                {table.getRowModel().rows?.length ? (
                  <SortableContext
                    items={dataIds}
                    strategy={verticalListSortingStrategy}
                  >
                    {table.getRowModel().rows.map((row) => (
                      <DraggableRow key={row.id} row={row} />
                    ))}
                  </SortableContext>
                ) : (
                  <TableRow>
                    <TableMessageCell
                      colSpan={getColumns().length}
                      className="h-24 text-center"
                    >
                      {filtered
                        ? 'Sin resultados para la búsqueda'
                        : 'Sin registros'}
                    </TableMessageCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </DndContext>
        </div>
        {hasMore && (
          <Button
            variant="outline"
            size="sm"
            className="self-center"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            Cargar más ventas
          </Button>
        )}
        <div className="flex items-center justify-between px-4">
          <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
            {table.getFilteredSelectedRowModel().rows.length} de{' '}
            {table.getFilteredRowModel().rows.length} filas(s) seleccionadas.
          </div>
          <div className="flex w-full items-center gap-8 lg:w-fit">
            <div className="hidden items-center gap-2 lg:flex">
              <Label htmlFor="rows-per-page" className="text-sm font-medium">
                Filas por página
              </Label>
              <Select
                value={`${table.state.pagination.pageSize}`}
                onValueChange={(value) => {
                  table.setPageSize(Number(value));
                }}
              >
                <SelectTrigger size="sm" className="w-20" id="rows-per-page">
                  <SelectValue
                    placeholder={table.state.pagination.pageSize}
                  />
                </SelectTrigger>
                <SelectContent side="top">
                  {[10, 20, 30, 40, 50].map((pageSize) => (
                    <SelectItem key={pageSize} value={`${pageSize}`}>
                      {pageSize}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-fit items-center justify-center text-sm font-medium">
              Página {table.state.pagination.pageIndex + 1} de{' '}
              {Math.max(table.getPageCount(), 1)}
            </div>
            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <Button
                variant="outline"
                className="hidden h-8 w-8 p-0 lg:flex"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Ir a primera página</span>
                <IconChevronsLeft />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Página anterior</span>
                <IconChevronLeft />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Siguiente página</span>
                <IconChevronRight />
              </Button>
              <Button
                variant="outline"
                className="hidden size-8 lg:flex"
                size="icon"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Ir a última página</span>
                <IconChevronsRight />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
