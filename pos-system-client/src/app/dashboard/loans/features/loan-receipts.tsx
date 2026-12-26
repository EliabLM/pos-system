"use client"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { LoanDetailView, LoanPaymentView } from "@/hooks/useLoans"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { formatLoanMoney, shortDay } from "./loan-format"
import LoanReceiptsPanel from "./loan-receipts-panel"

export const LOAN_RECEIPT_HINT = "Hasta 3 fotos del pagaré o el contrato firmado. Son privadas. JPG, PNG o WEBP, máximo 5 MB cada una."
export const LOAN_PAYMENT_RECEIPT_HINT = "Hasta 3 fotos del recibo firmado. Son privadas. JPG, PNG o WEBP, máximo 5 MB cada una."
const OPEN_HINT = "Toca una foto para verla en grande. Agregar o quitar queda en la Bitácora."

export function LoanReceiptsCard({ loan }: { loan: LoanDetailView }) {
  const enabled = usePaymentReceiptsEnabled()
  if (!enabled) return null
  return (
    <Card data-testid="loan-receipts-card">
      <CardHeader>
        <CardTitle>Pagaré o contrato</CardTitle>
      </CardHeader>
      <CardContent>
        <LoanReceiptsPanel
          scope={{ loanId: loan.id, paymentId: null }}
          receipts={loan.receipts}
          title={null}
          compact
          limitSubject="un préstamo"
          altPrefix="Pagaré o contrato"
          hint={loan.receipts.length > 0 ? OPEN_HINT : LOAN_RECEIPT_HINT}
          viewerDescription={`${loan.lender} · pagaré o contrato`}
          addedText="Foto agregada al pagaré o contrato."
          removedText="Foto quitada del préstamo."
          removeNote="Deja de verse en este préstamo. El préstamo no cambia. Queda en la Bitácora."
        />
      </CardContent>
    </Card>
  )
}

export const loanPaymentSummary = (payment: LoanPaymentView): string =>
  `${payment.paymentMethod.name} · ${shortDay(payment.paymentDate, true)} · ${formatLoanMoney(payment.amount)}`

interface LoanPaymentReceiptsDialogProps {
  loan: LoanDetailView
  payment: LoanPaymentView | null
  onOpenChange: (open: boolean) => void
}

export function LoanPaymentReceiptsDialog({ loan, payment, onOpenChange }: LoanPaymentReceiptsDialogProps) {
  return (
    <Dialog open={!!payment} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Soporte del pago</DialogTitle>
          <DialogDescription>{payment ? `${loan.lender} · ${loanPaymentSummary(payment)}` : ""}</DialogDescription>
        </DialogHeader>
        {payment && (
          <LoanReceiptsPanel
            key={payment.id}
            scope={{ loanId: loan.id, paymentId: payment.id }}
            receipts={payment.receipts}
            title="Foto del recibo"
            altPrefix="Recibo del pago"
            hint={payment.receipts.length > 0 ? OPEN_HINT : LOAN_PAYMENT_RECEIPT_HINT}
            viewerDescription={`${loan.lender} · ${loanPaymentSummary(payment)}`}
            addedText="Foto agregada al soporte del pago."
            removedText="Foto quitada del pago."
            removeNote="Deja de verse en este pago. El pago no cambia. Queda en la Bitácora."
          />
        )}
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Listo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
