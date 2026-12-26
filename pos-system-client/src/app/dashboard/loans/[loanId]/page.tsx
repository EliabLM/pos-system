import OwnerOnly from "../features/owner-only"
import LoanDetailScreen from "../features/loan-detail-screen"

export default async function LoanPage({ params }: { params: Promise<{ loanId: string }> }) {
  const { loanId } = await params
  return (
    <OwnerOnly>
      <LoanDetailScreen loanId={loanId} />
    </OwnerOnly>
  )
}
