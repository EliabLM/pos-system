export const CANCEL_SALE_FALLBACK_MESSAGE =
  'Ha ocurrido un error al cancelar la venta';

export function cancelSaleErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : CANCEL_SALE_FALLBACK_MESSAGE;
}

interface PreConfirmArgs {
  cancel: (reason?: string) => Promise<unknown>;
  showValidationMessage: (message: string) => void;
  reason: string;
}

export async function runCancelSalePreConfirm({
  cancel,
  showValidationMessage,
  reason,
}: PreConfirmArgs): Promise<boolean> {
  try {
    await cancel(reason || undefined);
    return true;
  } catch (error) {
    showValidationMessage(cancelSaleErrorMessage(error));
    return false;
  }
}
