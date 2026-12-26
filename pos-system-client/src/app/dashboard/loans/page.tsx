import OwnerOnly from "./features/owner-only"
import LoansScreen from "./features/loans-screen"

export default function LoansPage() {
  return (
    <OwnerOnly>
      <LoansScreen />
    </OwnerOnly>
  )
}
