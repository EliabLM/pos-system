/** Full name of a customer, as the web writes it. */
export const fullName = (customer: { firstName: string; lastName: string }): string =>
  `${customer.firstName} ${customer.lastName}`.trim();

/** Customers store `Passport`; the other document types are already Spanish. */
export const documentTypeLabel = (type: string | null): string | null => (type === 'Passport' ? 'Pasaporte' : type);
