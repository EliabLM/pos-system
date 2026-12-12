import { MembershipStatus } from '../../generated/prisma/enums.js';

export const ACTIVE_MEMBERSHIP_WHERE = {
  deletedAt: null,
  status: MembershipStatus.ACTIVE,
  organization: { isDeleted: false, isActive: true },
} as const;
export const ACTIVE_MEMBERSHIP_ORDER = { createdAt: 'asc' } as const;
