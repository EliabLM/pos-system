import { z } from 'zod';
import { BUSINESS_TYPES } from '@pos/core/business-config';

/** Set once in onboarding; it can't be created or changed afterwards. */
export { BUSINESS_TYPE_KEY } from '@pos/core/business-config';

export const businessTypeSchema = z.enum(BUSINESS_TYPES);
export type BusinessType = z.infer<typeof businessTypeSchema>;
