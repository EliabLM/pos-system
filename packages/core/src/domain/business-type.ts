/** The giro of a business: set once, when the organization is created. */
export const BUSINESS_TYPES = ['liquor_store', 'shoe_store'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
