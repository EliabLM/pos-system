import type { LoanDetail } from '@pos/dto-types';

import { ReceiptsSheet } from '@/features/purchases/payment-receipts-sheet';
import { loanMoney } from './loan-draft';
import { dayOnly } from './loan-payments-card';
import { useLoanReceiptPhotos, useRemoveLoanReceipt } from './use-loans';

const PAYMENT_NOTE = 'Deja de verse en este pago. El pago no cambia. Queda en la Bitácora.';
const LOAN_NOTE = 'Deja de verse en este préstamo. El préstamo no cambia. Queda en la Bitácora.';

export function LoanPaymentReceiptsSheet({ loan, paymentId, onClose }: { loan: LoanDetail; paymentId: string; onClose: () => void }) {
  const photos = useLoanReceiptPhotos();
  const remove = useRemoveLoanReceipt(loan.id, paymentId);
  const payment = loan.payments.find((item) => item.id === paymentId);
  if (!payment) return null;
  return (
    <ReceiptsSheet
      title="Soporte del pago"
      subtitle={`${payment.paymentMethod.name} · ${dayOnly(payment.paymentDate)} · ${loanMoney.format(payment.amount)}`}
      saved={payment.receipts}
      target={{ loanId: loan.id, paymentId }}
      photos={photos}
      remove={remove}
      removeNote={PAYMENT_NOTE}
      fieldTitle="Foto del recibo"
      hint="Hasta 3 fotos del recibo firmado. Son privadas."
      onClose={onClose}
    />
  );
}

export function LoanReceiptsSheet({ loan, onClose }: { loan: LoanDetail; onClose: () => void }) {
  const photos = useLoanReceiptPhotos();
  const remove = useRemoveLoanReceipt(loan.id, null);
  return (
    <ReceiptsSheet
      title="Pagaré o contrato"
      subtitle={`${loan.lender} · ${loanMoney.format(loan.principal)}`}
      saved={loan.receipts}
      target={{ loanId: loan.id, paymentId: null }}
      photos={photos}
      remove={remove}
      removeNote={LOAN_NOTE}
      fieldTitle="Fotos del pagaré o contrato"
      hint="Hasta 3 fotos del pagaré o el contrato firmado. Son privadas."
      onClose={onClose}
    />
  );
}

