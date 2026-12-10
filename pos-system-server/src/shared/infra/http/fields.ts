import { z } from 'zod';

/** Fields the administration writes share. A blank optional field is stored as `null` by the core. */
export const nameField = z.string().trim().min(1, 'El nombre es requerido').max(255, 'No puede superar 255 caracteres');
export const optionalField = z
  .string()
  .trim()
  .max(255, 'No puede superar 255 caracteres')
  .nullish()
  .describe('Opcional; vacío o `null` lo borra');

/** A change that changes nothing is a mistake of the client. */
export const hasChanges = (changes: Record<string, unknown>) =>
  Object.values(changes).some((value) => value !== undefined);
export const NO_CHANGES_MESSAGE = 'Envía lo que quieres cambiar';
