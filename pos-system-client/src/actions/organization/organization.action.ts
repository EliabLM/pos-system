'use server';

import { z } from 'zod';
import { RULE_ERROR_STATUS, RuleError } from '@pos/core/errors';
import { createOrganization as createInCore } from '@pos/core/organizations';
import type { Organization } from '@pos/core/prisma/client';
import { ActionResponse } from '@/interfaces';
import { actorErrorResponse, requireOnboardingUser } from '@/lib/auth/actor';
import { BusinessType, businessTypeSchema } from '../system-config/system-config.schemas';

const optionalText = (max: number) => z.string().trim().max(max).nullish();

const createOrganizationSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es requerido').max(150),
  email: z.string().trim().email('Email inválido').max(254),
  nit: z.string().max(30).nullish(),
  phone: optionalText(30),
  address: optionalText(255),
  city: optionalText(100),
  department: optionalText(100),
  taxId: optionalText(30),
});

export type CreateOrganizationInput = z.input<typeof createOrganizationSchema>;

export const createOrganization = async (
  organizationData: CreateOrganizationInput,
  businessType?: BusinessType | null
): Promise<ActionResponse<Organization | null>> => {
  try {
    const { userId } = await requireOnboardingUser();

    const parsed = createOrganizationSchema.safeParse(organizationData);
    const parsedType = businessTypeSchema.nullable().safeParse(businessType || null);
    if (!parsed.success || !parsedType.success) {
      return {
        status: 400,
        message: parsed.success ? 'Tipo de negocio inválido' : parsed.error.issues[0]?.message ?? 'Datos inválidos',
        data: null,
      };
    }

    const organization = await createInCore(userId, {
      ...parsed.data,
      nit: parsed.data.nit ?? null,
      businessType: parsedType.data,
    }, { kind: 'WEB' });

    return {
      status: 201,
      message: 'Organización creada exitosamente',
      data: organization,
    };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return denied;
    if (error instanceof RuleError) {
      return { status: RULE_ERROR_STATUS[error.kind], message: error.message, data: null };
    }

    console.error('Error creating organization:', error);

    return { status: 500, message: 'Error interno del servidor', data: null };
  }
};
