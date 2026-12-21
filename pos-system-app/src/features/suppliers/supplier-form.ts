import type { CreateSupplierRequest, Supplier } from '@pos/dto-types';

import { EMAIL } from '@/features/customers/customer-form';

export const SUPPLIER_FIELDS = [
  { name: 'name', label: 'Nombre', required: true, placeholder: 'Distribuidora ABC S.A.S.' },
  { name: 'contactName', label: 'Nombre de contacto', placeholder: 'Juan Pérez' },
  { name: 'email', label: 'Email', keyboard: 'email-address', placeholder: 'contacto@distribuidora.com' },
  { name: 'phone', label: 'Teléfono', keyboard: 'phone-pad', placeholder: '+57 300 123 4567' },
  { name: 'taxId', label: 'NIT', placeholder: '900123456-7' },
  { name: 'address', label: 'Dirección', placeholder: 'Calle 123 #45-67' },
  { name: 'city', label: 'Ciudad', placeholder: 'Bogotá' },
  { name: 'department', label: 'Departamento', placeholder: 'Cundinamarca' },
] as const;

export type SupplierField = (typeof SUPPLIER_FIELDS)[number]['name'];
export type SupplierValues = Record<SupplierField, string>;
export type SupplierErrors = Partial<Record<SupplierField, string>>;

export const supplierValues = (supplier?: Supplier): SupplierValues => ({
  name: supplier?.name ?? '',
  contactName: supplier?.contactName ?? '',
  email: supplier?.email ?? '',
  phone: supplier?.phone ?? '',
  taxId: supplier?.taxId ?? '',
  address: supplier?.address ?? '',
  city: supplier?.city ?? '',
  department: supplier?.department ?? '',
});

export function checkSupplier(values: SupplierValues): SupplierErrors {
  const errors: SupplierErrors = {};
  if (!values.name.trim()) errors.name = 'Nombre es requerido';
  if (values.email.trim() && !EMAIL.test(values.email.trim())) errors.email = 'Email inválido';
  return errors;
}

const SHORT_LIMITS: { field: SupplierField; min?: number; max: number; subject: string }[] = [
  { field: 'name', min: 2, max: 100, subject: 'El nombre' },
  { field: 'contactName', max: 100, subject: 'El nombre de contacto' },
  { field: 'email', max: 100, subject: 'El email' },
  { field: 'phone', min: 7, max: 20, subject: 'El teléfono' },
  { field: 'taxId', min: 5, max: 20, subject: 'El NIT/ID Fiscal' },
  { field: 'address', max: 200, subject: 'La dirección' },
  { field: 'city', max: 50, subject: 'La ciudad' },
  { field: 'department', max: 50, subject: 'El departamento' },
];

export function checkShortSupplier(values: SupplierValues): SupplierErrors {
  const errors = checkSupplier(values);
  for (const { field, min, max, subject } of SHORT_LIMITS) {
    const length = values[field].trim().length;
    if (length === 0 || errors[field]) continue;
    if (min && length < min) errors[field] = `${subject} debe tener al menos ${min} caracteres`;
    if (length > max) errors[field] = `${subject} debe tener máximo ${max} caracteres`;
  }
  return errors;
}

export function supplierBody(values: SupplierValues, isActive: boolean): CreateSupplierRequest {
  const optional = (field: SupplierField) => values[field].trim() || null;
  return {
    name: values.name.trim(),
    contactName: optional('contactName'),
    email: optional('email'),
    phone: optional('phone'),
    taxId: optional('taxId'),
    address: optional('address'),
    city: optional('city'),
    department: optional('department'),
    isActive,
  };
}
