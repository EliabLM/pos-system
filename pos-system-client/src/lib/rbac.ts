export const ROLE_ROUTES = {
  OWNER: [
    '/dashboard',
    '/dashboard/accounts-receivable',
    '/dashboard/audit',
    '/dashboard/brands',
    '/dashboard/categories',
    '/dashboard/customers',
    '/dashboard/expenses',
    '/dashboard/loans',
    '/dashboard/movements',
    '/dashboard/payment-methods',
    '/dashboard/pending-sales',
    '/dashboard/products',
    '/dashboard/profile',
    '/dashboard/reports',
    '/dashboard/sales',
    '/dashboard/sellers',
    '/dashboard/stores',
    '/dashboard/suppliers',
    '/dashboard/users',
  ],
  ADMIN: [
    '/dashboard',
    '/dashboard/sales',
    '/dashboard/accounts-receivable',
    '/dashboard/shifts',
    '/dashboard/cash-registers',
    '/dashboard/profile',
  ],
} as const;

export function hasRouteAccess(role: string, pathname: string): boolean {
  if (role === 'OWNER') {
    return true;
  }

  if (role === 'ADMIN') {
    const adminRoutes = ROLE_ROUTES.ADMIN;

    const sortedRoutes = [...adminRoutes].sort((a, b) => b.length - a.length);

    for (const route of sortedRoutes) {
      if (pathname === route) {
        return true;
      }

      if (route !== '/dashboard' && pathname.startsWith(`${route}/`)) {
        return true;
      }
    }

    return pathname === '/dashboard';
  }

  return false;
}

export function canMutate(role: string): boolean {
  return role === 'OWNER';
}

export function canManageSalePayments(role: string): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canCancelSale(role: string): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canDeleteSale(role: string): boolean {
  return role === 'OWNER';
}

export function isOwner(role: string): boolean {
  return role === 'OWNER';
}

export function isAdmin(role: string): boolean {
  return role === 'ADMIN';
}

export function getUnauthorizedRedirect(): string {
  return '/dashboard';
}
