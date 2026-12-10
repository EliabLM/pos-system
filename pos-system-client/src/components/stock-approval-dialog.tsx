import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { StockShortage } from '@/interfaces';
import { automaticEntryLabel, missingLabel } from '@/lib/sale-cart';

interface StockApprovalDialogProps {
  /** What is missing of the sale the owner tried to charge; `null` closes the popup. */
  shortages: StockShortage[] | null;
  approving: boolean;
  onApprove: () => void;
  /** Back to the cart: nothing was recorded. */
  onReject: () => void;
}

/**
 * The owner sells a product short of stock: it says what is missing and the
 * owner approves it on the spot (#328).
 */
export const StockApprovalDialog = ({ shortages, approving, onApprove, onReject }: StockApprovalDialogProps) => (
  <Dialog open={shortages !== null} onOpenChange={(open) => !open && !approving && onReject()}>
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Falta stock para esta venta</DialogTitle>
        <DialogDescription>
          Si la apruebas, la venta se registra y queda marcada como «Aprobada sin stock».
        </DialogDescription>
      </DialogHeader>

      <ul className="space-y-3">
        {shortages?.map((shortage) => (
          <li key={shortage.productId} className="rounded-md border p-3 text-sm">
            <p className="font-medium">{shortage.productName}</p>
            <p className="text-destructive">{missingLabel(shortage.requested, shortage.available)}</p>
            <p className="text-muted-foreground">
              {automaticEntryLabel(shortage.requested - shortage.available)}
            </p>
          </li>
        ))}
      </ul>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onReject} disabled={approving}>
          Rechazar
        </Button>
        <Button type="button" onClick={onApprove} disabled={approving}>
          {approving ? 'Aprobando…' : 'Aprobar'}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
