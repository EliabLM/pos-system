import { toast } from 'sonner';
import { GENERIC_ERROR_MESSAGE } from '@/constants';

export async function shown<Data>(run: () => Promise<Data>): Promise<Data> {
  try {
    return await run();
  } catch (error) {
    toast.error(error instanceof Error ? error.message : GENERIC_ERROR_MESSAGE);
    throw error;
  }
}
