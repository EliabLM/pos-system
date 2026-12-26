import OwnerOnly from "../../features/owner-only"
import EditLoanScreen from "../../features/edit-loan-screen"

export default async function EditLoanPage({ params }: { params: Promise<{ loanId: string }> }) {
  const { loanId } = await params
  return (
    <OwnerOnly>
      <EditLoanScreen loanId={loanId} />
    </OwnerOnly>
  )
}
