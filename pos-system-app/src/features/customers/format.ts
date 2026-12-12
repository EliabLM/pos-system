export const fullName = (customer: { firstName: string; lastName: string }): string =>
  `${customer.firstName} ${customer.lastName}`.trim();

export const documentTypeLabel = (type: string | null): string | null => (type === 'Passport' ? 'Pasaporte' : type);
