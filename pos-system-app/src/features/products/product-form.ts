import type { BusinessConfig, ProductRequest } from '@pos/dto-types';

import { parseAmount } from '@/features/shift/format';

export type BusinessType = BusinessConfig['businessType'];

export const EMPTY_PRODUCT = {
  name: '',
  categoryId: '',
  brandId: '',
  unitMeasureId: '',
  barcode: '',
  sku: '',
  description: '',
  costPrice: '',
  salePrice: '',
  currentStock: '',
  minStock: '',
  alcoholGrade: '',
  volume: '',
  size: '',
  color: '',
  model: '',
};

export type ProductValues = typeof EMPTY_PRODUCT;
export type ProductField = keyof ProductValues;
export type ProductErrors = Partial<Record<ProductField, string>>;

export const NAME_EXAMPLES: Record<'liquor_store' | 'shoe_store', string> = {
  liquor_store: 'Ej: Cerveza Corona 355ml',
  shoe_store: 'Ej: Nike Air Max 90 Rojo',
};

const INVALID = 'Debe ingresar un valor válido';
const INTEGER = 'Solo se permite ingresar números enteros';
const NEGATIVE = 'El valor mínimo permitido es 0';

type Read = { value: number } | { error: string };

function readMoney(text: string, required: string): Read {
  if (!text.trim()) return { error: required };
  if (text.trim().startsWith('-')) return { error: 'Solo se permite ingresar números positivos' };
  const value = parseAmount(text);
  if (value === null) return { error: INVALID };
  return value > 0 ? { value } : { error: 'Solo se permite ingresar números positivos' };
}

function readWhole(text: string, required: string): Read {
  const typed = text.trim();
  if (!typed) return { error: required };
  if (typed.startsWith('-')) return { error: NEGATIVE };
  if (/^(\d+|\d{1,3}(\.\d{3})+)$/.test(typed)) return { value: Number(typed.replaceAll('.', '')) };
  return { error: /^\d+[.,]\d+$/.test(typed) ? INTEGER : INVALID };
}

function readGrade(text: string): Read {
  const typed = text.trim().replace(',', '.');
  if (!typed) return { error: 'El grado alcohólico es obligatorio para licoreras' };
  if (typed.startsWith('-')) return { error: 'El grado alcohólico mínimo es 0%' };
  if (!/^\d+(\.\d{1,2})?$/.test(typed)) return { error: INVALID };
  return Number(typed) <= 100 ? { value: Number(typed) } : { error: 'El grado alcohólico máximo es 100%' };
}

function readVolume(text: string): Read {
  const volume = readWhole(text, 'El volumen es obligatorio para licoreras');
  return 'value' in volume && volume.value < 1 ? { error: 'El volumen mínimo es 1ml' } : volume;
}

export function moneyValue(text: string): number | null {
  const read = readMoney(text, INVALID);
  return 'value' in read ? read.value : null;
}

export function checkProduct(
  values: ProductValues,
  businessType: BusinessType,
): { errors: ProductErrors; body: ProductRequest | null } {
  const errors: ProductErrors = {};
  const take = (field: ProductField, read: Read) => {
    if ('value' in read) return read.value;
    errors[field] = read.error;
    return 0;
  };

  const name = values.name.trim();
  if (!name) errors.name = 'El nombre es requerido';
  else if (name.length < 3) errors.name = 'Debe ingresar mínimo 3 caracteres';
  if (!values.categoryId) errors.categoryId = 'La categoría es requerida';
  if (!values.brandId) errors.brandId = 'La marca es requerida';
  if (!values.unitMeasureId) errors.unitMeasureId = 'La unidad de medida es requerida';

  const costPrice = take('costPrice', readMoney(values.costPrice, 'El costo es requerido'));
  const salePrice = take('salePrice', readMoney(values.salePrice, 'El precio de venta es requerido'));
  const currentStock = take('currentStock', readWhole(values.currentStock, 'El stock actual es requerido'));
  const minStock = take('minStock', readWhole(values.minStock, 'El stock mínimo es requerido'));
  const liquor =
    businessType === 'liquor_store'
      ? {
          alcoholGrade: take('alcoholGrade', readGrade(values.alcoholGrade)),
          volume: take('volume', readVolume(values.volume)),
        }
      : {};

  if (Object.keys(errors).length > 0) return { errors, body: null };

  const optional = (field: 'barcode' | 'sku' | 'description' | 'size' | 'color' | 'model') => {
    const text = values[field].trim();
    return text ? { [field]: text } : {};
  };

  return {
    errors,
    body: {
      name,
      categoryId: values.categoryId,
      brandId: values.brandId,
      unitMeasureId: values.unitMeasureId,
      ...optional('barcode'),
      ...optional('sku'),
      ...optional('description'),
      costPrice,
      salePrice,
      currentStock,
      minStock,
      ...liquor,
      ...(businessType === 'shoe_store' ? { ...optional('size'), ...optional('color'), ...optional('model') } : {}),
    },
  };
}
