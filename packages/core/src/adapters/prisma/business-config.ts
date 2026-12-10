import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { blankToNull } from '../../domain/optional-text.js';
import { assertOwner } from '../../domain/owner-only.js';
import { isUniqueViolation } from './unique-violation.js';

/**
 * Configuration of the business, shared by the web and the API (ADR 0002):
 * - any member reads the giro: sales and products depend on it;
 * - only the OWNER reads the other keys, and creates and edits them;
 * - the giro (`business_type`) is set once, when the business is created: it is
 *   never created or changed afterwards.
 */
export const BUSINESS_TYPE_KEY = 'business_type';
export const BUSINESS_TYPES = ['liquor_store', 'shoe_store'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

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

const toBusinessType = (value: string | undefined): BusinessType | null =>
  BUSINESS_TYPES.find((type) => type === value) ?? null;

function assertNotBusinessType(key: string) {
  if (key === BUSINESS_TYPE_KEY) throw new RuleError('FORBIDDEN', BUSINESS_TYPE_LOCKED_MESSAGE);
}

/** The giro of the actor's business, or `null` when it has none. */
export async function getBusinessType(db: ConfigDb, actor: Actor): Promise<BusinessType | null> {
  const config = await db.systemConfig.findFirst({
    where: { organizationId: actor.organizationId, key: BUSINESS_TYPE_KEY, isDeleted: false },
    select: { value: true },
  });
  return toBusinessType(config?.value);
}

/** The giro, and the configuration by key: all of it for the OWNER, only the giro for anyone else. */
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
  db: ConfigDb,
  actor: Actor,
  { key, value, type = 'STRING', description }: { key: string; value: string; type?: string | undefined; description?: string | null | undefined },
): Promise<BusinessSetting> {
  assertOwner(actor);
  assertNotBusinessType(key);
  const duplicate = () => new RuleError('CONFLICT', DUPLICATE_SETTING_MESSAGE);
  const where = { organizationId: actor.organizationId, key, isDeleted: false };
  if (await db.systemConfig.findFirst({ where, select: { id: true } })) throw duplicate();
  try {
    return await db.systemConfig.create({
      data: { organizationId: actor.organizationId, key, value, type, description: blankToNull(description) ?? null },
      select: settingSelect,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate();
    throw error;
  }
}

/** Changes the value of a key that exists. */
export async function updateBusinessSetting(
  db: ConfigDb,
  actor: Actor,
  key: string,
  value: string,
): Promise<BusinessSetting> {
  assertOwner(actor);
  assertNotBusinessType(key);
  const where = { organizationId: actor.organizationId, key, isDeleted: false };
  const existing = await db.systemConfig.findFirst({ where, select: { id: true } });
  if (!existing) throw new RuleError('NOT_FOUND', SETTING_NOT_FOUND_MESSAGE);
  return db.systemConfig.update({
    where: { id: existing.id, organizationId: actor.organizationId },
    data: { value, updatedAt: new Date() },
    select: settingSelect,
  });
}
