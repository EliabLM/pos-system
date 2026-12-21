import { ApiClientError } from '@pos/api-client';
import type { Member, UpdateMemberRequest } from '@pos/dto-types';

export interface MemberValues {
  name: string;
  storeId: string;
  active: boolean;
}

export interface PasswordValues {
  password: string;
  confirmPassword: string;
}

export type MemberErrors = Partial<Record<'name' | keyof PasswordValues, string>>;

export const NO_STORE = 'none';

export const memberValues = (member: Member): MemberValues => ({
  name: member.name,
  storeId: member.store?.id ?? NO_STORE,
  active: member.status === 'ACTIVE',
});

export function checkMember({ name }: MemberValues, { password, confirmPassword }: PasswordValues): MemberErrors {
  const errors: MemberErrors = {};
  if (!name.trim()) errors.name = 'El nombre es requerido';
  else if (name.trim().length < 3) errors.name = 'Debe ingresar mínimo 3 caracteres';
  if (confirmPassword !== password) errors.confirmPassword = 'Las contraseñas no coinciden';
  return errors;
}

export function memberChanges(member: Member, values: MemberValues): UpdateMemberRequest {
  const before = memberValues(member);
  const name = values.name.trim();
  return {
    ...(name !== before.name ? { name } : {}),
    ...(values.storeId !== before.storeId ? { storeId: values.storeId === NO_STORE ? null : values.storeId } : {}),
    ...(values.active !== before.active ? { isActive: values.active } : {}),
  };
}

export const passwordProblem = (error: Error | null) =>
  error instanceof ApiClientError ? error.problem.errors?.find((item) => item.field === 'password')?.message : undefined;
