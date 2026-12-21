export const fullName = (customer: { firstName: string; lastName: string }): string =>
  `${customer.firstName} ${customer.lastName}`.trim();

export const documentTypeLabel = (type: string | null): string | null => (type === 'Passport' ? 'Pasaporte' : type);

export const initials = (customer: { firstName: string; lastName: string }): string =>
  `${customer.firstName.charAt(0)}${customer.lastName.charAt(0)}`.toUpperCase();
