"use client"

import { Skeleton } from "@/components/ui/skeleton"
import { useLoan } from "@/hooks/useLoans"
import LoanForm from "./loan-form"
import LoanNotFound from "./loan-not-found"

export default function EditLoanScreen({ loanId }: { loanId: string }) {
  const loan = useLoan(loanId)
  if (loan.isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6" aria-busy="true" aria-label="Cargando préstamo">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full max-w-3xl" />
      </div>
    )
  }
  if (!loan.data) return <LoanNotFound onRetry={() => void loan.refetch()} />
  return <LoanForm key={loan.data.id} loan={loan.data} />
}
