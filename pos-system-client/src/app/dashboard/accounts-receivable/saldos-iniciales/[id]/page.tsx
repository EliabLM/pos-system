"use client"

import { useParams } from "next/navigation"
import OpeningBalanceScreen from "../../features/opening-balance-screen"

export default function OpeningBalancePage() {
  const { id } = useParams<{ id: string }>()
  return <OpeningBalanceScreen id={id} />
}
