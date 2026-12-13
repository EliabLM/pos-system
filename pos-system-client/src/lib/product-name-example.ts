import type { BusinessType } from '@pos/core/business-config';

const EXAMPLES: Record<BusinessType, string> = {
  liquor_store: 'Ej: Cerveza Corona 355ml',
  shoe_store: 'Ej: Nike Air Max 90 Rojo',
};

export function productNameExample(businessType: BusinessType | null | undefined): string {
  return businessType ? EXAMPLES[businessType] : 'Nombre del producto';
}
