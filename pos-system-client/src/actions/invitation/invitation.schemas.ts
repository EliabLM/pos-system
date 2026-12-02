import { z } from 'zod';

/** Input of an invitation: e-mail and store. Organization and role never come from the client. */
export const createInvitationInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido').max(254),
  // #89: an ADMIN always operates one store; the OWNER picks it when inviting.
  storeId: z
    .string({ error: 'Selecciona una tienda válida' })
    .uuid('Selecciona una tienda válida'),
});

export const invitationIdSchema = z.string().uuid('ID de invitación inválido');
