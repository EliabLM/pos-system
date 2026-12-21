'use client';

import { IconTrash } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';

const TYPE_LABEL = { IN: 'Entrada', OUT: 'Salida', ADJUSTMENT: 'Ajuste' } as const;

interface MovementDeletionProps {
  movement: {
    type: keyof typeof TYPE_LABEL;
    previousStock: number;
    newStock: number;
    product: { name: string };
    deletion: { allowed: boolean; reason: string | null };
  };
  moment: string;
  confirming: boolean;
  pending: boolean;
  error: string | null;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function MovementDeletion({
  movement,
  moment,
  confirming,
  pending,
  error,
  onAsk,
  onCancel,
  onConfirm,
}: MovementDeletionProps) {
  const { previousStock, newStock, product, deletion } = movement;
  const change = newStock - previousStock;
  const failure = error && (
    <p role="alert" className="text-sm text-destructive">
      No se pudo borrar el movimiento. {error}
    </p>
  );

  if (!deletion.allowed) {
    return (
      <div className="space-y-2">
        {failure}
        {deletion.reason !== error && <p className="text-sm text-muted-foreground">{deletion.reason}</p>}
      </div>
    );
  }

  if (!confirming) {
    return (
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={onAsk}>
          <IconTrash className="size-4" aria-hidden="true" />
          Borrar movimiento
        </Button>
        <p className="text-sm text-muted-foreground">
          Es el último movimiento del producto y se registró a mano: al borrarlo, el stock vuelve a {previousStock}.
        </p>
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby="movement-deletion-title" className="space-y-2 rounded-lg border border-destructive/40 p-3">
      <p id="movement-deletion-title" className="font-semibold">
        ¿Borrar este movimiento?
      </p>
      <div className="text-sm">
        <div className="flex justify-between gap-3 font-medium">
          <span className="min-w-0 break-words">{product.name}</span>
          <span className="font-mono">{change > 0 ? `+${change}` : change}</span>
        </div>
        <p className="text-muted-foreground">{`${TYPE_LABEL[movement.type]} · ${moment}`}</p>
      </div>
      <p className="text-sm text-muted-foreground">
        El stock vuelve a {previousStock} {Math.abs(previousStock) === 1 ? 'unidad' : 'unidades'}. El borrado queda en
        la Bitácora con tu nombre.
      </p>
      {failure}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button variant="destructive" onClick={onConfirm} disabled={pending}>
          {pending ? 'Borrando…' : 'Sí, borrar'}
        </Button>
      </div>
    </div>
  );
}
