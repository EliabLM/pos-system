import * as yup from 'yup';

export const productReferenceFields = {
  categoryId: yup.string().default(''),
  brandId: yup.string().default(''),
  unitMeasureId: yup.string().default(''),
};

export function referenceOrNull(value: string | null | undefined): string | null {
  return value ? value : null;
}
