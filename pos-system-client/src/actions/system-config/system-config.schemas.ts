import { z } from 'zod';

/** Set once in onboarding; it can't be created or changed afterwards. */
export const BUSINESS_TYPE_KEY = 'business_type';

export const businessTypeSchema = z.enum(['liquor_store', 'shoe_store']);
export type BusinessType = z.infer<typeof businessTypeSchema>;
