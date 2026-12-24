"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useActiveSuppliers } from "@/hooks/useSuppliers"
import type { PurchaseDetail } from "@/hooks/usePurchases"
import OpeningBalanceDialog from "../../purchases/features/opening-balance-dialog"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (id: string) => void
}

export default function OpeningBalanceSupplierDialog({ open, onOpenChange, onCreated }: Props) {
  const [supplierId, setSupplierId] = useState("")
  const [filling, setFilling] = useState(false)
  const suppliers = useActiveSuppliers().data?.suppliers ?? []
  const supplier = suppliers.find((candidate) => candidate.id === supplierId)

  const close = () => {
    setFilling(false)
    setSupplierId("")
    onOpenChange(false)
  }

  return (
    <>
      <Dialog open={open && !filling} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Anotar saldo inicial</DialogTitle>
            <DialogDescription>
              Una deuda de antes de usar POS Ágil. ¿De qué proveedor es? Si es nuevo, créalo primero en Proveedores.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="opening-supplier">Proveedor</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger id="opening-supplier" className="w-full">
                <SelectValue placeholder="Escoge el proveedor" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">Solo los activos. Para uno desactivado, hazlo desde su ficha.</p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button type="button" disabled={!supplier} onClick={() => setFilling(true)}>
              Continuar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {supplier && (
        <OpeningBalanceDialog
          supplier={supplier}
          open={open && filling}
          onOpenChange={(next) => (next ? undefined : close())}
          onCreated={(created: PurchaseDetail) => {
            close()
            onCreated(created.id)
          }}
        />
      )}
    </>
  )
}
