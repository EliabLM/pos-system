import type { CustomerDetail } from '@pos/dto-types';

export const DOCUMENT_TYPES = [
  { value: 'CC', label: 'Cédula de Ciudadanía' },
  { value: 'NIT', label: 'NIT' },
  { value: 'CE', label: 'Cédula de Extranjería' },
  { value: 'Passport', label: 'Pasaporte' },
];

export const EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'documentType',
  'document',
  'address',
  'city',
  'department',
] as const;

export type CustomerField = (typeof FIELDS)[number];
export type CustomerValues = Record<CustomerField, string>;
export type CustomerErrors = Partial<Record<CustomerField, string>>;

export function customerValues(customer?: CustomerDetail): CustomerValues {
  return Object.fromEntries(FIELDS.map((field) => [field, customer?.[field] ?? ''])) as CustomerValues;
}

export function customerBody(values: CustomerValues) {
  const optional = (field: CustomerField) => values[field].trim() || null;
  return {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    email: optional('email'),
    phone: optional('phone'),
    documentType: optional('documentType'),
    document: optional('document'),
    address: optional('address'),
    city: optional('city'),
    department: optional('department'),
  };
}

export function checkCustomer(values: CustomerValues): CustomerErrors {
  const errors: CustomerErrors = {};
  if (!values.firstName.trim()) errors.firstName = 'Nombre es requerido';
  if (!values.lastName.trim()) errors.lastName = 'Apellido es requerido';
  if (values.email.trim() && !EMAIL.test(values.email.trim())) errors.email = 'Email inválido';
  return errors;
}
