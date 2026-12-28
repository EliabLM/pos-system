import type { CollectionMessage } from '@pos/dto-types';

export type CollectionPreview = CollectionMessage;
export type CollectionWarning = CollectionMessage['warnings'][number];

export const noPhoneText = 'Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha.';

export const collectionOpenLabel = (warnings: readonly unknown[]): string =>
  warnings.length > 0 ? 'Abrir de todos modos' : 'Abrir WhatsApp';

export const collectionOpenedText = (firstName: string): string =>
  `Se abrió WhatsApp con el mensaje para ${firstName}. Revísalo y envíalo desde allí.`;

export const editCustomerPath = ({ firstName, lastName }: { firstName: string; lastName: string }): string =>
  `/dashboard/customers?buscar=${encodeURIComponent(`${firstName} ${lastName}`.trim())}`;

export const collectionTargetOf = (customer: { id: string } | null, balance: number): string | null =>
  customer && balance > 0 ? customer.id : null;
