"use client"

import { useParams } from "next/navigation"
import CustomerAccountScreen from "../features/customer-account-screen"

export default function CustomerAccountPage() {
  const { customerId } = useParams<{ customerId: string }>()
  return <CustomerAccountScreen target={customerId} />
}
