import Swal from 'sweetalert2';

export async function confirmWrite(
  write: () => Promise<unknown>,
  fallbackMessage: string
): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error) {
    console.error(fallbackMessage, error);
    Swal.showValidationMessage(
      error instanceof Error && error.message.trim() ? error.message : fallbackMessage
    );
    return false;
  }
}
