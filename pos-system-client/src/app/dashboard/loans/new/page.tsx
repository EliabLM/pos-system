import OwnerOnly from "../features/owner-only"
import LoanForm from "../features/loan-form"

export default function NewLoanPage() {
  return (
    <OwnerOnly>
      <LoanForm />
    </OwnerOnly>
  )
}
