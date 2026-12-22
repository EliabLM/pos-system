import type { Invitation, Member } from '@pos/dto-types';
import type { MembershipRole } from '@pos/core/prisma/browser';

export interface UserFilters {
  isActive?: boolean;
  role?: MembershipRole;
  storeId?: string;
  search?: string;
}

export interface UpdateUserInput {
  name?: string;
  isActive?: boolean;
  password?: string;
  role?: MembershipRole;
  storeId?: string | null;
}

export interface WebUser {
  id: string;
  name: string;
  email: string;
  role: MembershipRole;
  isActive: boolean;
  isDeleted: boolean;
  emailVerified: boolean;
  storeId: string | null;
  store: { id: string; name: string } | null;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PendingInvitation = Invitation;

const toDate = (value: string | null): Date | null => (value ? new Date(value) : null);

export function toWebUser(member: Member): WebUser {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    role: member.role,
    isActive: member.status === 'ACTIVE',
    isDeleted: member.status === 'DELETED',
    emailVerified: member.emailVerified,
    storeId: member.store?.id ?? null,
    store: member.store,
    lastLoginAt: toDate(member.lastLoginAt),
    passwordChangedAt: toDate(member.passwordChangedAt),
    createdAt: new Date(member.createdAt),
    updatedAt: new Date(member.updatedAt),
  };
}

export const newestFirst = (users: WebUser[]): WebUser[] =>
  [...users].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

export function toUserStatus(isActive: boolean | undefined): 'active' | 'inactive' | undefined {
  if (isActive === undefined) return undefined;
  return isActive ? 'active' : 'inactive';
}
