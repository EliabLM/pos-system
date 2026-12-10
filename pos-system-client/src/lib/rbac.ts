// ROLE-BASED ACCESS CONTROL (RBAC) UTILITIES

// ============================================
// ROLE-BASED ACCESS CONTROL (RBAC) UTILITIES
// ============================================

/**
 * Define allowed routes per role
 *
 * OWNER: Full access to all routes including:
 * - Reports module (analytics and insights)
 * - Suppliers management
 * - Parametrization (categories, brands, payment methods, stores)
 * - Users management
 * - Customers management
 * - Products management
 * - Inventory movements
 *
 * ADMIN: Limited access only to:
 * - Dashboard (view only)
 * - Sales operations (create, view sales)
 *
 * ADMIN RESTRICTIONS:
 * - NO access to Reports module
 * - NO access to Suppliers management
 * - NO access to Parametrization
 * - NO access to Users management
 * - NO access to Customers management
 * - NO access to Products management
 * - NO access to Inventory movements
 */
export const ROLE_ROUTES = {
  OWNER: [
    '/dashboard',
    '/dashboard/audit', // Auditoría - OWNER ONLY
    '/dashboard/brands',
    '/dashboard/categories',
    '/dashboard/customers',
    '/dashboard/movements',
    '/dashboard/payment-methods',
    '/dashboard/pending-sales', // Ventas por aprobar - OWNER ONLY
    '/dashboard/products',
    '/dashboard/reports', // Reports module - OWNER ONLY
    '/dashboard/sales',
    '/dashboard/sellers', // Vendedores (sin cuenta) - OWNER ONLY
    '/dashboard/stores',
    '/dashboard/suppliers', // Suppliers - OWNER ONLY
    '/dashboard/users',
  ],
  ADMIN: [
    '/dashboard',
    '/dashboard/sales',
    '/dashboard/shifts',
    '/dashboard/cash-registers',
    // ADMIN ONLY has access to Dashboard, Sales, Turnos and Cajas (read-only)
    // NO access to: /dashboard/reports
    // NO access to: /dashboard/suppliers
    // NO access to: /dashboard/customers
    // NO access to: /dashboard/products
    // NO access to: /dashboard/movements
    // NO access to: Parametrization routes (brands, categories, payment-methods, stores)
    // NO access to: /dashboard/users
  ],
} as const;

/**
 * Check if a user role has access to a specific route
 *
 * @param role - User role (OWNER or ADMIN)
 * @param pathname - Route pathname to check
 * @returns true if user has access, false otherwise
 */
export function hasRouteAccess(role: string, pathname: string): boolean {
  // OWNER has access to all routes
  if (role === 'OWNER') {
    return true;
  }

  // ADMIN only has access to specific routes
  if (role === 'ADMIN') {
    const adminRoutes = ROLE_ROUTES.ADMIN;

    // Sort routes by length (longest first) to match most specific routes first
    // This prevents /dashboard from matching /dashboard/products
    const sortedRoutes = [...adminRoutes].sort((a, b) => b.length - a.length);

    for (const route of sortedRoutes) {
      // Exact match
      if (pathname === route) {
        return true;
      }

      // For nested routes: /dashboard/sales/new should match /dashboard/sales
      // But /dashboard/products should NOT match /dashboard
      if (route !== '/dashboard' && pathname.startsWith(`${route}/`)) {
        return true;
      }
    }

    // Special case: /dashboard exact match only (no nested routes except explicitly allowed)
    return pathname === '/dashboard';
  }

  // Unknown roles have no access
  return false;
}

/**
 * Check if a user has permission to perform mutations (create, update, delete)
 */
export function canMutate(role: string): boolean {
  return role === 'OWNER';
}

/**
 * Check if a user can edit sale status
 */
export function canEditSaleStatus(role: string): boolean {
  return role === 'OWNER';
}

/**
 * Check if a user can register, edit and delete abonos (payments of a sale).
 * The server further limits the ADMIN to the sales of its store.
 */
export function canManageSalePayments(role: string): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

/**
 * Check if a user can cancel sales
 */
export function canCancelSale(role: string): boolean {
  // The ADMIN cancels only sales of its own open shift (the server enforces it).
  return role === 'OWNER' || role === 'ADMIN';
}

/**
 * Check if a user can delete sales
 */
export function canDeleteSale(role: string): boolean {
  return role === 'OWNER';
}

/**
 * Check if a user has the owner role
 */
export function isOwner(role: string): boolean {
  return role === 'OWNER';
}

/**
 * Check if a user has the admin role
 */
export function isAdmin(role: string): boolean {
  return role === 'ADMIN';
}

/**
 * Get redirect path for unauthorized access
 */
export function getUnauthorizedRedirect(): string {
  return '/dashboard';
}
