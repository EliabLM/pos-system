"use client"

import { Suspense } from "react"
import AccountsReceivableScreen from "./features/accounts-receivable-screen"

export default function AccountsReceivablePage() {
  return (
    <Suspense>
      <AccountsReceivableScreen />
    </Suspense>
  )
}
