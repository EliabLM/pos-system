"use client"

import * as React from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const SKELETON_ROWS = 5

const TableLoadingContext = React.createContext(false)

function Table({
  className,
  loading,
  refreshing,
  ...props
}: React.ComponentProps<"table"> & { loading: boolean; refreshing: boolean }) {
  return (
    <TableLoadingContext.Provider value={loading}>
      <div className="relative">
        {refreshing && !loading && (
          <div
            data-slot="table-refreshing"
            aria-hidden="true"
            className="bg-primary absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse"
          />
        )}
        <div
          data-slot="table-container"
          aria-busy={loading || refreshing}
          className="@container relative w-full overflow-x-auto"
        >
          <table
            data-slot="table"
            className={cn("w-full caption-bottom text-sm", className)}
            {...props}
          />
        </div>
      </div>
    </TableLoadingContext.Provider>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({
  className,
  columns,
  children,
  ...props
}: React.ComponentProps<"tbody"> & { columns: number }) {
  const loading = React.useContext(TableLoadingContext)

  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    >
      {loading
        ? Array.from({ length: SKELETON_ROWS }, (_, row) => (
            <TableRow key={row}>
              {Array.from({ length: columns }, (_, column) => (
                <TableCell key={column}>
                  <Skeleton className="h-5 w-full min-w-4" />
                  {row === 0 && column === 0 && (
                    <span className="sr-only" role="status">
                      Cargando...
                    </span>
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))
        : children}
    </tbody>
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "bg-muted/50 border-t font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "text-foreground h-10 px-2 text-left align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableMessageCell({
  className,
  children,
  ...props
}: React.ComponentProps<"td">) {
  return (
    <TableCell className={cn("px-0", className)} {...props}>
      <div
        data-slot="table-message"
        className="sticky left-0 w-[100cqw] px-4 text-center whitespace-normal"
      >
        {children}
      </div>
    </TableCell>
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("text-muted-foreground mt-4 text-sm", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableMessageCell,
  TableCaption,
}
