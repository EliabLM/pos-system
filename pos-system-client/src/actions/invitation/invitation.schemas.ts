import { z } from 'zod';

export const createInvitationInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido').max(254),
  storeId: z
    .string({ error: 'Selecciona una tienda válida' })
    .uuid('Selecciona una tienda válida'),
});

export const invitationIdSchema = z.string().uuid('ID de invitación inválido');
