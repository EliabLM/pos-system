"use client"

import { IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { LoanDiscountView } from "@/hooks/useLoans"
import { formatLoanMoney, shortDay } from "./loan-format"

interface LoanDiscountsCardProps {
  discounts: LoanDiscountView[]
  onDelete: (discount: LoanDiscountView) => void
}

export default function LoanDiscountsCard({ discounts, onDelete }: LoanDiscountsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rebajas</CardTitle>
        <CardDescription>Bajan el capital, pero no son pagos ni ganancia.</CardDescription>
      </CardHeader>
      <CardContent>
        {discounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin rebajas. Si te perdonan una parte, anótala en «Más acciones».</p>
        ) : (
          <ul className="divide-y" data-testid="loan-discounts">
            {discounts.map((discount) => (
              <li key={discount.id} className="flex items-start justify-between gap-3 py-3" data-testid="loan-discount-row">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">{shortDay(discount.discountDate, true)}</p>
                  <p className="break-words text-sm text-muted-foreground">{discount.reason}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="font-semibold tabular-nums">{formatLoanMoney(discount.amount)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Borrar la rebaja del ${shortDay(discount.discountDate, true)}`}
                    onClick={() => onDelete(discount)}
                  >
                    <IconTrash className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
