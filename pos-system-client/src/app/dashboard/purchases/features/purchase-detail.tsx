"use client"

import { useState } from "react"
import Link from "next/link"
import { IconLoader2, IconPencil, IconPhoto, IconPlus, IconTrash } from "@tabler/icons-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { usePurchaseById, type PurchaseDetail, type SupplierDiscountView, type SupplierPaymentView } from "@/hooks/usePurchases"
import { businessDayKey } from "@/lib/time"
import { cn } from "@/lib/utils"
import { ReceivedPurchaseDialog, type ReceivedNotice } from "./below-cost-received"
import CancelBlockedDialog from "./cancel-blocked-dialog"
import { DeleteDiscountDialog, EditDiscountDialog, RecordDiscountDialog } from "./discount-dialogs"
import DeletePaymentDialog from "./delete-payment-dialog"
import EditPaymentDialog from "./edit-payment-dialog"
import { canDeleteOpeningBalance, canUndoStillOwed, openingBalanceTitle } from "./opening-balance"
import OpeningBalanceDialog from "./opening-balance-dialog"
import { installmentNote, planDescription, type Installment } from "./payment-plan"
import PaymentPlanDialog from "./payment-plan-dialog"
import PaymentReceiptsDialog from "./payment-receipts-dialog"
import { day, dayAndTime } from "./purchase-days"
import { formatPurchaseMoney, payableNow, purchaseStateOf } from "./purchase-payments"
import ReceivePurchaseDialog from "./receive-purchase-dialog"
import RecordPaymentDialog from "./record-payment-dialog"
import { DeleteOpeningBalanceDialog, StillOwedCard, UndoStillOwed } from "./still-owed"
import { useCancelPurchaseFlow } from "./use-cancel-purchase-flow"

function Row({ label, value, strong, className }: { label: string; value: React.ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 border-b py-2.5 text-sm last:border-b-0", className)}>
      <span className={strong ? "text-base font-semibold" : "text-muted-foreground"}>{label}</span>
      <span className={cn("text-right tabular-nums", strong ? "text-base font-semibold" : "font-medium")}>{value}</span>
    </div>
  )
}

function StateBadge({ purchase }: { purchase: PurchaseDetail }) {
  const state = purchaseStateOf(purchase)
  return (
    <Badge variant="outline" className={state.className}>
      {state.label}
    </Badge>
  )
}

function PaymentsCard({
  purchase,
  onRecord,
  onEdit,
  onDelete,
  onReceipts,
}: {
  purchase: PurchaseDetail
  onRecord: () => void
  onEdit: (payment: SupplierPaymentView) => void
  onDelete: (payment: SupplierPaymentView) => void
  onReceipts: (payment: SupplierPaymentView) => void
}) {
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const columns = receiptsEnabled
    ? "md:grid-cols-[6.5rem_minmax(0,1fr)_5.5rem_7rem_4.5rem]"
    : "md:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_8rem_4.5rem]"
  const advance = purchase.status === "PENDING"
  const payable = payableNow(purchase)
  const untracked = purchase.paymentStatus === "NO_PAYMENT_DATA"
  const empty = advance
    ? "Todavía no hay anticipos."
    : purchase.kind === "OPENING_BALANCE"
      ? "Ninguno todavía. Si ya le pagaste algo, anótalo con su fecha real."
      : purchase.stillOwed
        ? "Ninguno. Anota los pagos que ya hiciste, con su fecha real."
        : "Todavía no hay pagos."
  return (
    <Card>
      <CardHeader className="flex flex-col items-start justify-between gap-4 space-y-0 sm:flex-row">
        <div className="space-y-1">
          <CardTitle>{advance ? "Anticipos" : "Pagos"}</CardTitle>
          {advance && (
            <CardDescription>Pagos antes de recibirla. Al recibirla, el saldo ya los descuenta.</CardDescription>
          )}
          {untracked && (
            <CardDescription>
              Se recibió antes de registrar pagos en POS: no tiene datos de pago y no suma a lo que debes.
            </CardDescription>
          )}
        </div>
        {payable !== null && payable > 0 && (
          <Button variant={advance ? "outline" : "default"} onClick={onRecord} className="shrink-0">
            <IconPlus className="h-4 w-4" />
            {advance ? "Registrar anticipo" : "Registrar pago"}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {purchase.payments.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{empty}</p>
        ) : (
          <div className="text-sm">
            <div className={cn("hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid", columns)}>
              <span>Fecha</span>
              <span>{receiptsEnabled ? "Medio y nota" : "Medio de pago"}</span>
              {!receiptsEnabled && <span>Nota</span>}
              {receiptsEnabled && <span>Soporte</span>}
              <span className="text-right">Monto</span>
              <span className="sr-only">Acciones</span>
            </div>
            {purchase.payments.map((payment) => (
              <div
                key={payment.id}
                data-testid="supplier-payment"
                className={cn("grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b px-3 py-3 md:items-center", columns)}
              >
                <span className="md:order-1">{day(payment.paymentDate)}</span>
                <span className={cn("text-right font-medium tabular-nums", receiptsEnabled ? "md:order-4" : "md:order-5")}>{formatPurchaseMoney(payment.amount)}</span>
                {receiptsEnabled ? (
                  <span className="col-span-2 min-w-0 md:order-2 md:col-span-1">
                    <span className="block text-muted-foreground md:text-foreground">{payment.paymentMethod.name}</span>
                    {payment.notes && <span className="block break-words text-muted-foreground">{payment.notes}</span>}
                  </span>
                ) : (
                  <>
                    <span className="text-muted-foreground md:order-2 md:text-foreground">{payment.paymentMethod.name}</span>
                    <span className="col-span-2 break-words text-muted-foreground md:order-3 md:col-span-1">{payment.notes ?? ""}</span>
                  </>
                )}
                {receiptsEnabled && (
                  <span className="-ml-2 md:order-3">
                    <ReceiptsButton payment={payment} onClick={() => onReceipts(payment)} />
                  </span>
                )}
                <div className={cn("flex justify-end gap-1", receiptsEnabled ? "md:order-5" : "col-span-2 md:order-6 md:col-span-1")}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Editar ${advance ? "anticipo" : "pago"} del ${day(payment.paymentDate)}`}
                    onClick={() => onEdit(payment)}
                  >
                    <IconPencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Borrar ${advance ? "anticipo" : "pago"} del ${day(payment.paymentDate)}`}
                    onClick={() => onDelete(payment)}
                  >
                    <IconTrash className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ReceiptsButton({ payment, onClick }: { payment: SupplierPaymentView; onClick: () => void }) {
  const count = payment.receipts.length
  return count > 0 ? (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5 px-2 tabular-nums"
      onClick={onClick}
      aria-label={`Ver soporte del pago del ${day(payment.paymentDate)}: ${count} ${count === 1 ? "foto" : "fotos"}`}
    >
      <IconPhoto className="h-4 w-4" />
      {count}
    </Button>
  ) : (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5 px-2 font-normal text-muted-foreground"
      onClick={onClick}
      aria-label={`Agregar soporte al pago del ${day(payment.paymentDate)}`}
    >
      <IconPlus className="h-3.5 w-3.5" />
      Agregar
    </Button>
  )
}

function DiscountsCard({
  purchase,
  onRecord,
  onEdit,
  onDelete,
}: {
  purchase: PurchaseDetail
  onRecord: () => void
  onEdit: (discount: SupplierDiscountView) => void
  onDelete: (discount: SupplierDiscountView) => void
}) {
  return (
    <Card data-testid="supplier-discounts">
      <CardHeader className="flex flex-col items-start justify-between gap-4 space-y-0 sm:flex-row">
        <div className="space-y-1">
          <CardTitle>Rebajas</CardTitle>
          <CardDescription>Bajan el saldo, pero no son pagos.</CardDescription>
        </div>
        {purchase.balance > 0 && (
          <Button variant="outline" onClick={onRecord} className="shrink-0">
            <IconPlus className="h-4 w-4" />
            Registrar rebaja
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {purchase.discounts.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            Ninguna todavía. Si el proveedor te descuenta algo, anótalo aquí con su motivo.
          </p>
        ) : (
          <div className="text-sm">
            <div className="hidden grid-cols-[7rem_1fr_8rem_4.5rem] gap-4 border-b px-3 py-2 text-muted-foreground md:grid">
              <span>Fecha</span>
              <span>Motivo</span>
              <span className="text-right">Monto</span>
              <span className="sr-only">Acciones</span>
            </div>
            {purchase.discounts.map((discount) => (
              <div
                key={discount.id}
                data-testid="supplier-discount"
                className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b px-3 py-3 md:grid-cols-[7rem_1fr_8rem_4.5rem] md:items-center"
              >
                <span>{day(discount.discountDate)}</span>
                <span className="text-right font-medium tabular-nums md:order-last md:col-start-3">
                  {formatPurchaseMoney(discount.amount)}
                </span>
                <span className="col-span-2 break-words text-muted-foreground md:col-span-1 md:col-start-2 md:row-start-1 md:text-foreground">
                  {discount.reason}
                </span>
                <div className="col-span-2 flex justify-end gap-1 md:col-span-1 md:col-start-4 md:row-start-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Editar rebaja del ${day(discount.discountDate)}`}
                    onClick={() => onEdit(discount)}
                  >
                    <IconPencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Borrar rebaja del ${day(discount.discountDate)}`}
                    onClick={() => onDelete(discount)}
                  >
                    <IconTrash className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const DiscountedRow = ({ purchase }: { purchase: PurchaseDetail }) =>
  purchase.discounted > 0 ? <Row label="Rebajas" value={formatPurchaseMoney(purchase.discounted)} /> : null

const INSTALLMENT_STATES: Record<Installment["status"], { label: string; badge: string; dot: string }> = {
  PAID: {
    label: "Pagada",
    badge: "border-transparent bg-green-500/10 text-green-700 dark:text-green-400",
    dot: "bg-green-500 border-green-500",
  },
  OVERDUE: {
    label: "Vencida",
    badge: "border-transparent bg-red-500/10 text-red-600 dark:text-red-400",
    dot: "bg-red-600 border-red-600",
  },
  UPCOMING: { label: "Por venir", badge: "border-border bg-transparent text-foreground", dot: "border-muted-foreground/50" },
}

function PlanCard({ purchase, onEdit }: { purchase: PurchaseDetail; onEdit: () => void }) {
  const today = businessDayKey(new Date())
  const { plan, installments } = purchase
  const canEdit = purchase.balance > 0
  return (
    <Card data-testid="payment-plan">
      <CardHeader className="flex flex-col items-start justify-between gap-4 space-y-0 sm:flex-row">
        <div className="min-w-0 space-y-1">
          <CardTitle>Plan de pagos</CardTitle>
          <CardDescription>
            {plan
              ? planDescription(plan, day)
              : purchase.kind === "OPENING_BALANCE"
                ? "Sin plan: nunca sale vencido."
                : purchase.stillOwed
                  ? "Sin plan: nunca sale vencida."
                  : "Sin plan: la pagas cuando puedas. Suma a lo que debes, pero nunca sale vencida."}
          </CardDescription>
        </div>
        {plan && canEdit && (
          <Button variant="outline" onClick={onEdit} className="shrink-0">
            Cambiar plan
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!plan ? (
          canEdit && (
            <Button variant="outline" onClick={onEdit}>
              <IconPlus className="h-4 w-4" />
              Definir plan
            </Button>
          )
        ) : (
          <div className="text-sm">
            <div className="hidden grid-cols-[9rem_8rem_6rem_1fr] gap-4 border-b px-3 py-2 text-muted-foreground md:grid">
              <span>Fecha</span>
              <span className="text-right">Valor</span>
              <span>Estado</span>
              <span />
            </div>
            {installments.map((installment) => {
              const state = INSTALLMENT_STATES[installment.status]
              const note = installmentNote(installment, { today, last: installments.length > 1 && installment.number === installments.length })
              return (
                <div
                  key={installment.number}
                  data-testid="installment"
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3 md:grid-cols-[9rem_8rem_6rem_1fr]"
                >
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full border", state.dot)} aria-hidden />
                    {day(installment.dueDate)}
                  </span>
                  <span
                    className={cn(
                      "text-right tabular-nums",
                      installment.status === "OVERDUE" && "font-semibold text-red-600 dark:text-red-400",
                    )}
                  >
                    {formatPurchaseMoney(installment.amount)}
                  </span>
                  <span>
                    <Badge variant="outline" className={state.badge}>
                      {state.label}
                    </Badge>
                  </span>
                  <span className="text-right text-muted-foreground md:text-left">{note}</span>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ItemsCard({ purchase }: { purchase: PurchaseDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Productos</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {purchase.purchaseItems.map((item) => (
          <div key={item.id} className="flex items-start justify-between gap-4 border-b py-2.5 last:border-b-0">
            <div className="min-w-0">
              <p className="break-words font-medium">{item.product.name}</p>
              <p className="text-muted-foreground">
                {item.quantity} × {formatPurchaseMoney(item.unitPrice)}
              </p>
            </div>
            <span className="tabular-nums">{formatPurchaseMoney(item.quantity * item.unitPrice)}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function BalanceRow({ purchase }: { purchase: PurchaseDetail }) {
  return (
    <Row
      label="Saldo por pagar"
      value={
        <span data-testid="purchase-balance" className={purchase.balance === 0 ? "text-green-600 dark:text-green-400" : undefined}>
          {formatPurchaseMoney(purchase.balance)}
        </span>
      }
      strong
    />
  )
}

function OverdueRow({ purchase }: { purchase: PurchaseDetail }) {
  if (purchase.overdue <= 0) return null
  return (
    <Row
      label="Vencido"
      value={<span data-testid="purchase-overdue">{formatPurchaseMoney(purchase.overdue)}</span>}
      className="text-red-600 dark:text-red-400 [&>span]:!text-red-600 dark:[&>span]:!text-red-400 [&>span:last-child]:font-semibold"
    />
  )
}

function OpeningBalanceSummary({ purchase }: { purchase: PurchaseDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saldo</CardTitle>
      </CardHeader>
      <CardContent>
        <Row label="Monto" value={formatPurchaseMoney(purchase.total)} className="[&>span:last-child]:font-semibold" />
        <Row label="Pagado" value={formatPurchaseMoney(purchase.paid)} />
        <DiscountedRow purchase={purchase} />
        <BalanceRow purchase={purchase} />
        <OverdueRow purchase={purchase} />
        <p className="pt-3 text-sm text-muted-foreground">
          No mueve el stock. Se borra solo si no tiene pagos ni rebajas; al editarlo, no puede bajar de lo ya pagado y rebajado.
        </p>
      </CardContent>
    </Card>
  )
}

function UntrackedSummary({ purchase }: { purchase: PurchaseDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Compra</CardTitle>
      </CardHeader>
      <CardContent>
        <Row label="Estado" value={<StateBadge purchase={purchase} />} />
        <Row label="Total" value={formatPurchaseMoney(purchase.total)} className="[&>span:last-child]:font-semibold" />
        {purchase.paymentStatus !== "NO_PAYMENT_DATA" && <BalanceRow purchase={purchase} />}
        <OverdueRow purchase={purchase} />
        {canUndoStillOwed(purchase) && <UndoStillOwed purchase={purchase} />}
      </CardContent>
    </Card>
  )
}

function SummaryCards({ purchase }: { purchase: PurchaseDetail }) {
  if (purchase.kind === "OPENING_BALANCE") return <OpeningBalanceSummary purchase={purchase} />
  if (purchase.paymentStatus === "NO_PAYMENT_DATA" || canUndoStillOwed(purchase)) {
    return <UntrackedSummary purchase={purchase} />
  }
  const units = purchase.purchaseItems.reduce((sum, item) => sum + item.quantity, 0)
  const compra = (
    <Card>
      <CardHeader>
        <CardTitle>Compra</CardTitle>
      </CardHeader>
      <CardContent>
        <Row label="Estado" value={<StateBadge purchase={purchase} />} />
        {purchase.status === "PENDING" && (
          <>
            <Row label="Total" value={formatPurchaseMoney(purchase.total)} className="[&>span:last-child]:font-semibold" />
            <Row label="Anticipos" value={formatPurchaseMoney(purchase.paid)} />
            <Row
              label="Faltará al recibirla"
              value={formatPurchaseMoney(payableNow(purchase) ?? 0)}
              className="[&>span:last-child]:font-semibold"
            />
            <p className="pt-3 text-sm text-muted-foreground">
              Una compra pendiente no cuenta como deuda: todavía la puedes cancelar.
            </p>
          </>
        )}
        {purchase.status !== "PENDING" && (
          <>
            <Row label="Proveedor" value={purchase.supplier.name} />
            <Row label="Fecha" value={dayAndTime(purchase.purchaseDate)} />
            <Row label="Productos" value={`${purchase.purchaseItems.length} · ${units.toLocaleString("es-CO")} unidades`} />
          </>
        )}
      </CardContent>
    </Card>
  )
  if (purchase.status !== "RECEIVED") return compra
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Saldo</CardTitle>
        </CardHeader>
        <CardContent>
          <Row label="Total" value={formatPurchaseMoney(purchase.total)} className="[&>span:last-child]:font-semibold" />
          <Row label="Pagado" value={formatPurchaseMoney(purchase.paid)} />
          <DiscountedRow purchase={purchase} />
          <BalanceRow purchase={purchase} />
          <OverdueRow purchase={purchase} />
        </CardContent>
      </Card>
      {compra}
    </>
  )
}

export default function PurchaseDetailView({ id }: { id: string }) {
  const { data: purchase, isLoading, error } = usePurchaseById(id)
  const [recording, setRecording] = useState(false)
  const [editing, setEditing] = useState<SupplierPaymentView | null>(null)
  const [deleting, setDeleting] = useState<SupplierPaymentView | null>(null)
  const [receiptsOf, setReceiptsOf] = useState<string | null>(null)
  const [planning, setPlanning] = useState(false)
  const [discounting, setDiscounting] = useState(false)
  const [editingDiscount, setEditingDiscount] = useState<SupplierDiscountView | null>(null)
  const [deletingDiscount, setDeletingDiscount] = useState<SupplierDiscountView | null>(null)
  const [editingBalance, setEditingBalance] = useState(false)
  const [deletingBalance, setDeletingBalance] = useState(false)
  const [receiving, setReceiving] = useState(false)
  const [received, setReceived] = useState<ReceivedNotice | null>(null)
  const cancelFlow = useCancelPurchaseFlow()

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <IconLoader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }
  if (!purchase) {
    return (
      <div className="space-y-4 p-4 md:p-8">
        <p className="text-muted-foreground">{error?.message ?? "Compra no encontrada"}</p>
        <Button variant="outline" asChild>
          <Link href="/dashboard/purchases">Volver a Compras</Link>
        </Button>
      </div>
    )
  }

  const openingBalance = purchase.kind === "OPENING_BALANCE"
  const untracked = purchase.paymentStatus === "NO_PAYMENT_DATA"
  const subtitle = openingBalance
    ? purchase.notes ?? "Deuda de antes de POS"
    : purchase.status === "RECEIVED" && purchase.receivedDate
      ? `recibida el ${day(purchase.receivedDate)}`
      : purchase.status === "CANCELLED"
        ? `cancelada · ${day(purchase.purchaseDate)}`
        : day(purchase.purchaseDate)

  return (
    <div className="space-y-6 p-4 md:p-8 md:pt-6">
      {openingBalance ? (
        <nav className="text-sm text-muted-foreground" aria-label="Ruta">
          <Link href="/dashboard/suppliers" className="hover:text-foreground">
            Proveedores
          </Link>
          <span className="mx-2">/</span>
          <span>{purchase.supplier.name}</span>
          <span className="mx-2">/</span>
          <span className="text-foreground">Saldo inicial</span>
        </nav>
      ) : (
        <nav className="text-sm text-muted-foreground" aria-label="Ruta">
          <Link href="/dashboard/purchases" className="hover:text-foreground">
            Compras
          </Link>
          <span className="mx-2">/</span>
          <span className="text-foreground">{purchase.purchaseNumber}</span>
        </nav>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold md:text-3xl">
            {openingBalance && purchase.balanceDate
              ? openingBalanceTitle(purchase.balanceDate)
              : `Compra ${purchase.purchaseNumber}`}
          </h1>
          <p className="text-sm text-muted-foreground">
            {purchase.supplier.name} · {subtitle}
          </p>
        </div>
        {openingBalance && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditingBalance(true)}>
              <IconPencil className="h-4 w-4" />
              Editar
            </Button>
            {canDeleteOpeningBalance(purchase) && (
              <Button
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setDeletingBalance(true)}
              >
                <IconTrash className="h-4 w-4" />
                Borrar
              </Button>
            )}
          </div>
        )}
        {purchase.status === "PENDING" && (
          <div className="flex gap-2">
            <Button variant="outline" disabled={cancelFlow.cancelling} onClick={() => cancelFlow.start(purchase)}>
              Cancelar compra
            </Button>
            <Button onClick={() => setReceiving(true)}>Recibir</Button>
          </div>
        )}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {untracked && purchase.payments.length === 0 ? (
            <StillOwedCard purchase={purchase} />
          ) : (
            <PaymentsCard purchase={purchase} onRecord={() => setRecording(true)} onEdit={setEditing}
              onDelete={setDeleting}
              onReceipts={(payment) => setReceiptsOf(payment.id)}
            />
          )}
          {purchase.status === "RECEIVED" && !untracked && (purchase.balance > 0 || purchase.plan) && (
            <PlanCard purchase={purchase} onEdit={() => setPlanning(true)} />
          )}
          {purchase.status === "RECEIVED" && !untracked && (purchase.balance > 0 || purchase.discounts.length > 0) && (
            <DiscountsCard
              purchase={purchase}
              onRecord={() => setDiscounting(true)}
              onEdit={setEditingDiscount}
              onDelete={setDeletingDiscount}
            />
          )}
          {!openingBalance && <ItemsCard purchase={purchase} />}
        </div>
        <div className="space-y-6">
          <SummaryCards purchase={purchase} />
        </div>
      </div>
      <RecordPaymentDialog purchase={purchase} open={recording} onOpenChange={setRecording} />
      <EditPaymentDialog
        purchase={purchase}
        payment={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onDelete={(payment) => {
          setEditing(null)
          setDeleting(payment)
        }}
      />
      <DeletePaymentDialog purchase={purchase} payment={deleting} onOpenChange={(open) => !open && setDeleting(null)} />
      <PaymentReceiptsDialog
        purchase={purchase}
        payment={purchase.payments.find((payment) => payment.id === receiptsOf) ?? null}
        onOpenChange={(open) => !open && setReceiptsOf(null)}
      />
      <PaymentPlanDialog purchase={purchase} open={planning} onOpenChange={setPlanning} />
      <RecordDiscountDialog purchase={purchase} open={discounting} onOpenChange={setDiscounting} />
      <EditDiscountDialog
        purchase={purchase}
        discount={editingDiscount}
        onOpenChange={(open) => !open && setEditingDiscount(null)}
        onDelete={(discount) => {
          setEditingDiscount(null)
          setDeletingDiscount(discount)
        }}
      />
      <DeleteDiscountDialog
        purchase={purchase}
        discount={deletingDiscount}
        onOpenChange={(open) => !open && setDeletingDiscount(null)}
      />
      {openingBalance && (
        <>
          <OpeningBalanceDialog balance={purchase} open={editingBalance} onOpenChange={setEditingBalance} />
          <DeleteOpeningBalanceDialog balance={purchase} open={deletingBalance} onOpenChange={setDeletingBalance} />
        </>
      )}
      {receiving && (
        <ReceivePurchaseDialog
          purchaseId={purchase.id}
          open
          onOpenChange={(open) => !open && setReceiving(false)}
          onReceived={(belowCost, message) => setReceived({ belowCost, message, purchaseId: purchase.id })}
        />
      )}
      {received && received.belowCost.length > 0 && (
        <ReceivedPurchaseDialog
          belowCost={received.belowCost}
          message={received.message}
          onClose={() => setReceived(null)}
        />
      )}
      <CancelBlockedDialog purchase={cancelFlow.blocked} onClose={cancelFlow.closeBlocked} />
    </div>
  )
}
