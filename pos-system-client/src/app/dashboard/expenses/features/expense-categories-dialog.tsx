"use client"

import { useState } from "react"
import { toast } from "sonner"
import { IconCheck, IconPencil, IconTrash, IconX } from "@tabler/icons-react"
import type { ExpenseCategoryItem } from "@/hooks/useExpenses"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  ExpenseCategoryError,
  useCreateExpenseCategory,
  useDeleteExpenseCategory,
  useExpenseCategories,
  useUpdateExpenseCategory,
} from "@/hooks/useExpenses"

interface ExpenseCategoriesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface Notice {
  categoryId: string
  message: string
  offerDeactivate: boolean
}

const failure = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

export default function ExpenseCategoriesDialog({ open, onOpenChange }: ExpenseCategoriesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <CategoriesContent />}
    </Dialog>
  )
}

function CategoriesContent() {
  const categories = useExpenseCategories("all")
  const create = useCreateExpenseCategory()
  const update = useUpdateExpenseCategory()
  const remove = useDeleteExpenseCategory()
  const [newName, setNewName] = useState("")
  const [addError, setAddError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const busy = create.isPending || update.isPending || remove.isPending
  const items = categories.data ?? []

  const add = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    setAddError(null)
    try {
      await create.mutateAsync(newName)
      setNewName("")
      toast.success("Categoría agregada")
    } catch (error) {
      setAddError(failure(error, "No se pudo agregar la categoría"))
    }
  }

  const startRename = (category: ExpenseCategoryItem) => {
    setNotice(null)
    setConfirmingId(null)
    setEditingId(category.id)
    setDraft(category.name)
  }

  const saveRename = async (category: ExpenseCategoryItem) => {
    if (busy) return
    setNotice(null)
    try {
      await update.mutateAsync({ id: category.id, changes: { name: draft } })
      setEditingId(null)
      toast.success("Categoría renombrada")
    } catch (error) {
      setNotice({ categoryId: category.id, message: failure(error, "No se pudo renombrar la categoría"), offerDeactivate: false })
    }
  }

  const toggle = async (category: ExpenseCategoryItem) => {
    if (busy) return
    setNotice(null)
    setConfirmingId(null)
    try {
      await update.mutateAsync({ id: category.id, changes: { isActive: !category.isActive } })
      toast.success(category.isActive ? "Categoría desactivada" : "Categoría activada")
    } catch (error) {
      setNotice({ categoryId: category.id, message: failure(error, "No se pudo cambiar la categoría"), offerDeactivate: false })
    }
  }

  const confirmDelete = async (category: ExpenseCategoryItem) => {
    if (busy) return
    setNotice(null)
    try {
      await remove.mutateAsync(category.id)
      setConfirmingId(null)
      toast.success("Categoría borrada")
    } catch (error) {
      setConfirmingId(null)
      setNotice({
        categoryId: category.id,
        message: failure(error, "No se pudo borrar la categoría"),
        offerDeactivate: error instanceof ExpenseCategoryError && error.status === 409 && category.isActive,
      })
    }
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg [&>*]:min-w-0">
      <DialogHeader>
        <DialogTitle>Categorías de gasto</DialogTitle>
        <DialogDescription>
          Agrupa tus gastos como piensas tu negocio. Una categoría desactivada no sale al registrar, pero sus gastos
          siguen en la lista y en los reportes.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={add} className="space-y-2" noValidate>
        <label htmlFor="new-expense-category" className="text-sm font-medium">
          Nueva categoría
        </label>
        <div className="flex gap-2">
          <Input
            id="new-expense-category"
            value={newName}
            maxLength={100}
            placeholder="Por ejemplo, Empaques"
            onChange={(event) => setNewName(event.target.value)}
            aria-invalid={!!addError}
          />
          <Button type="submit" disabled={busy || !newName.trim()}>
            Agregar
          </Button>
        </div>
        {addError && (
          <p className="text-sm text-destructive" role="alert">
            {addError}
          </p>
        )}
      </form>

      {categories.isError && (
        <p className="text-sm text-destructive" role="alert">
          No se pudieron cargar las categorías
        </p>
      )}
      <ul className="divide-y rounded-md border" data-testid="expense-category-list">
        {categories.isLoading && <li className="p-3 text-sm text-muted-foreground">Cargando...</li>}
        {items.map((category) => (
          <li key={category.id} className="space-y-2 p-3" data-testid="expense-category-row">
            {editingId === category.id ? (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveRename(category)
                }}
              >
                <Input
                  value={draft}
                  maxLength={100}
                  className="min-w-0 flex-1"
                  aria-label={`Nuevo nombre de ${category.name}`}
                  onChange={(event) => setDraft(event.target.value)}
                  autoFocus
                />
                <Button type="submit" size="sm" disabled={busy || !draft.trim()}>
                  <IconCheck className="mr-1 h-4 w-4" />
                  Guardar
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)}>
                  <IconX className="mr-1 h-4 w-4" />
                  Cancelar
                </Button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 max-w-full items-center gap-2">
                  <span className="truncate font-medium">{category.name}</span>
                  {!category.isActive && <Badge variant="secondary" className="shrink-0">Desactivada</Badge>}
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => startRename(category)}
                    aria-label={`Renombrar ${category.name}`}
                  >
                    <IconPencil className="mr-1 h-4 w-4" />
                    Renombrar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => toggle(category)}>
                    {category.isActive ? "Desactivar" : "Activar"}
                    <span className="sr-only"> {category.name}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => {
                      setNotice(null)
                      setConfirmingId(category.id)
                    }}
                    aria-label={`Borrar ${category.name}`}
                  >
                    <IconTrash className="mr-1 h-4 w-4" />
                    Borrar
                  </Button>
                </div>
              </div>
            )}
            {confirmingId === category.id && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2 text-sm">
                <span className="flex-1">¿Borrar {category.name}? Solo se borra si no tiene gastos.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirmingId(null)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => confirmDelete(category)}>
                  Sí, borrar
                </Button>
              </div>
            )}
            {notice?.categoryId === category.id && (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="space-y-2">
                  <p>{notice.message}</p>
                  {notice.offerDeactivate && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => toggle(category)}>
                      Desactivar {category.name}
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}
          </li>
        ))}
        {!categories.isLoading && items.length === 0 && (
          <li className="p-3 text-sm text-muted-foreground">Aún no tienes categorías de gasto.</li>
        )}
      </ul>
    </DialogContent>
  )
}
