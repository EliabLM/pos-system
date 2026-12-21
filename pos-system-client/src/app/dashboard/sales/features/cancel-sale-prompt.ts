import { cancelReasonError } from '@pos/core/cancel-reason';

export const CANCEL_SALE_FALLBACK_MESSAGE =
  'Ha ocurrido un error al cancelar la venta';

export function cancelSaleErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : CANCEL_SALE_FALLBACK_MESSAGE;
}

interface PreConfirmArgs {
  cancel: (reason: string) => Promise<unknown>;
  showValidationMessage: (message: string) => void;
  reason: string;
}

export async function runCancelSalePreConfirm({
  cancel,
  showValidationMessage,
  reason,
}: PreConfirmArgs): Promise<boolean> {
  const reasonError = cancelReasonError(reason);
  if (reasonError) {
    showValidationMessage(reasonError);
    return false;
  }
  try {
    await cancel(reason.trim());
    return true;
  } catch (error) {
    showValidationMessage(cancelSaleErrorMessage(error));
    return false;
  }
}
