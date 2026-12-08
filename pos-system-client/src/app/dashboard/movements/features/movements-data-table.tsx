'use client';

import * as React from 'react';
import { RefreshCcw, Loader2Icon } from 'lucide-react';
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
  IconLayoutColumns,
  IconPackageOff,
} from '@tabler/icons-react';
import {
  ColumnFiltersState,
  flexRender,
  SortingState,
  useTable,
  ColumnVisibilityState,
} from '@tanstack/react-table';
import { features, type AppRow } from '@/lib/table-features';
import { useStickyPagination } from '@/hooks/useStickyPagination';

import { Button } from '@/components/ui/button';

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
import { getColumns, StockMovementWithRelations } from './columns';

function DraggableRow({ row }: { row: AppRow<StockMovementWithRelations> }) {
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

export interface MovementsDataTableProps {
  data: StockMovementWithRelations[];
  loading: boolean;
  /** Asks again for the list on screen, with the filters it was built with. */
  onRefresh: () => void;
  refreshing: boolean;
  showFilters: boolean;
  filtered?: boolean;
  /** Changes when the filters do: the table goes back to its first page. */
  filtersKey: string;
}

export function MovementsDataTable({
  data,
  loading,
  onRefresh,
  refreshing,
  filtered = false,
  showFilters,
  filtersKey,
}: MovementsDataTableProps) {
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] =
    React.useState<ColumnVisibilityState>({
      reason: false,
      reference: false,
      'store.name': false,
    });
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  );
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: 'createdAt', desc: true },
  ]);
  const [pagination, setPagination] = useStickyPagination(filtersKey, data.length);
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

  // Stable column defs: a new cell function on every render remounts the row
  // actions, which closes the detail dialog whenever the list refetches.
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

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active && over && active.id !== over.id) {
      // Stock movements are immutable audit records - no reordering
    }
  }

  return (
    <div className="w-full flex-col justify-start gap-6">
      {/* Table Controls */}
      <div className="flex items-center justify-between mb-4">
        <div className="text-sm text-muted-foreground">
          {table.getFilteredSelectedRowModel().rows.length > 0 && (
            <span>
              {table.getFilteredSelectedRowModel().rows.length} de{' '}
              {table.getFilteredRowModel().rows.length} fila(s) seleccionadas
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!showFilters &&
            (!refreshing ? (
              <Button
                variant="outline"
                size="sm"
                disabled={showFilters}
                onClick={onRefresh}
                aria-label="Actualizar datos"
              >
                <RefreshCcw className="size-4" />
                <span className="hidden sm:inline ml-2">Actualizar</span>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                <Loader2Icon className="size-4 animate-spin" />
                <span className="hidden sm:inline ml-2">Actualizando...</span>
              </Button>
            ))}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                aria-label="Personalizar columnas"
              >
                <IconLayoutColumns className="size-4" />
                <span className="hidden lg:inline ml-2">
                  Personalizar columnas
                </span>
                <span className="lg:hidden ml-2">Columnas</span>
                <IconChevronDown className="size-4 ml-2" />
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

      {/* Table */}
      <div className="relative flex flex-col gap-4 overflow-auto">
        <div className="overflow-hidden rounded-lg border">
          <DndContext
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
            sensors={sensors}
            id={sortableId}
          >
            <Table>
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
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableMessageCell
                      colSpan={getColumns().length}
                      className="h-24 text-center"
                    >
                      <div className="flex items-center justify-center gap-2">
                        <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
                        <span className="text-muted-foreground">
                          Cargando movimientos...
                        </span>
                      </div>
                    </TableMessageCell>
                  </TableRow>
                ) : table.getRowModel().rows?.length ? (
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
                      className="h-32 text-center"
                    >
                      <div className="flex flex-col items-center justify-center gap-3 py-8">
                        <IconPackageOff className="size-12 text-muted-foreground/50" />
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-muted-foreground">
                            {filtered
                              ? 'Sin resultados para la búsqueda'
                              : 'No hay movimientos registrados'}
                          </p>
                          {!filtered && (
                            <p className="text-xs text-muted-foreground">
                              Los movimientos aparecerán aquí cuando se
                              registren ventas o ajustes de stock
                            </p>
                          )}
                        </div>
                      </div>
                    </TableMessageCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </DndContext>
        </div>

        {/* Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-2">
          <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
            {table.getFilteredSelectedRowModel().rows.length} de{' '}
            {table.getFilteredRowModel().rows.length} fila(s) seleccionadas.
          </div>
          <div className="flex w-full sm:w-auto items-center gap-4 lg:gap-8">
            <div className="hidden items-center gap-2 lg:flex">
              <Label
                htmlFor="rows-per-page"
                className="text-sm font-medium whitespace-nowrap"
              >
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
            <div className="flex w-fit items-center justify-center text-sm font-medium whitespace-nowrap">
              Página {table.state.pagination.pageIndex + 1} de{' '}
              {Math.max(table.getPageCount(), 1)}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="hidden h-8 w-8 p-0 lg:flex"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
                aria-label="Ir a primera página"
              >
                <span className="sr-only">Ir a primera página</span>
                <IconChevronsLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                aria-label="Página anterior"
              >
                <span className="sr-only">Página anterior</span>
                <IconChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                aria-label="Siguiente página"
              >
                <span className="sr-only">Siguiente página</span>
                <IconChevronRight className="size-4" />
              </Button>
              <Button
                variant="outline"
                className="hidden size-8 lg:flex"
                size="icon"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
                aria-label="Ir a última página"
              >
                <span className="sr-only">Ir a última página</span>
                <IconChevronsRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
