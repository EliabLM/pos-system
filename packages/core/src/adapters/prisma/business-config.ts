import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { BUSINESS_TYPES, type BusinessType } from '../../domain/business-type.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { auditCreated, auditUpdated, lockForChange, rowValues } from './bitacora.js';
import { isUniqueViolation } from './unique-violation.js';

export const BUSINESS_TYPE_KEY = 'business_type';
export { BUSINESS_TYPES, type BusinessType };

export const BUSINESS_TYPE_LOCKED_MESSAGE = 'No se puede cambiar el tipo de negocio después del onboarding';
export const SETTING_NOT_FOUND_MESSAGE = 'Configuración no encontrada';
export const DUPLICATE_SETTING_MESSAGE = 'Ya existe una configuración con esa clave';

export interface BusinessSetting {
  key: string;
  value: string;
  type: string;
  description: string | null;
}

const settingSelect = { key: true, value: true, type: true, description: true } satisfies Prisma.SystemConfigSelect;

type ConfigDb = Pick<PrismaClient, 'systemConfig'>;
type ConfigWriteDb = Pick<PrismaClient, 'systemConfig' | '$transaction'>;

const settingTarget = (id: string) => ({ targetType: 'business_setting', targetId: id });

const toBusinessType = (value: string | undefined): BusinessType | null =>
  BUSINESS_TYPES.find((type) => type === value) ?? null;

function assertNotBusinessType(key: string) {
  if (key === BUSINESS_TYPE_KEY) throw new RuleError('FORBIDDEN', BUSINESS_TYPE_LOCKED_MESSAGE);
}

export async function getBusinessType(db: ConfigDb, actor: Actor): Promise<BusinessType | null> {
  const config = await db.systemConfig.findFirst({
    where: { organizationId: actor.organizationId, key: BUSINESS_TYPE_KEY, isDeleted: false },
    select: { value: true },
  });
  return toBusinessType(config?.value);
}

export async function getBusinessConfig(
  db: ConfigDb,
  actor: Actor,
): Promise<{ businessType: BusinessType | null; settings: BusinessSetting[] }> {
  const settings = await db.systemConfig.findMany({
    where: {
      organizationId: actor.organizationId,
      isDeleted: false,
      ...(actor.role === 'OWNER' ? {} : { key: BUSINESS_TYPE_KEY }),
    },
    select: settingSelect,
    orderBy: { key: 'asc' },
  });
  return {
    businessType: toBusinessType(settings.find(({ key }) => key === BUSINESS_TYPE_KEY)?.value),
    settings,
  };
}

export async function createBusinessSetting(
  db: ConfigWriteDb,
  actor: Actor,
  { key, value, type = 'STRING', description }: { key: string; value: string; type?: string | undefined; description?: string | null | undefined },
): Promise<BusinessSetting> {
  assertOwner(actor);
  assertNotBusinessType(key);
  const duplicate = () => new RuleError('CONFLICT', DUPLICATE_SETTING_MESSAGE);
  const where = { organizationId: actor.organizationId, key, isDeleted: false };
  if (await db.systemConfig.findFirst({ where, select: { id: true } })) throw duplicate();
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.systemConfig.create({
        data: { organizationId: actor.organizationId, key, value, type, description: blankToNull(description) ?? null },
      });
      await auditCreated(tx, actor, 'business_setting.created', settingTarget(row.id), rowValues(row));
      return { key: row.key, value: row.value, type: row.type, description: row.description };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate();
    throw error;
  }
}

export async function updateBusinessSetting(
  db: ConfigWriteDb,
  actor: Actor,
  key: string,
  value: string,
): Promise<BusinessSetting> {
  assertOwner(actor);
  assertNotBusinessType(key);
  const where = { organizationId: actor.organizationId, key, isDeleted: false };
  const existing = await db.systemConfig.findFirst({ where, select: { id: true } });
  if (!existing) throw new RuleError('NOT_FOUND', SETTING_NOT_FOUND_MESSAGE);
  return db.$transaction(async (tx) => {
    const notFound = () => new RuleError('NOT_FOUND', SETTING_NOT_FOUND_MESSAGE);
    if (!(await lockForChange(tx, 'systemConfig', actor.organizationId, existing.id))) throw notFound();
    const before = await tx.systemConfig.findFirst({ where: { ...where, id: existing.id } });
    if (!before) throw notFound();
    const row = await tx.systemConfig.update({
      where: { id: existing.id, organizationId: actor.organizationId },
      data: { value, updatedAt: new Date() },
    });
    await auditUpdated(tx, actor, 'business_setting.updated', settingTarget(row.id), rowValues(before), rowValues(row));
    return { key: row.key, value: row.value, type: row.type, description: row.description };
  });
}
