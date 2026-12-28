const ALLOWED_PREFIX = /^\/dashboard(?:[/?#]|$)/;

export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  if (!ALLOWED_PREFIX.test(value)) return null;
  if (/[\\\u0000-\u001f]/.test(value) || value.includes('//')) return null;
  return value;
}

export const OVERDUE_SALES_PATH = '/dashboard/sales?status=OVERDUE';
export const ACCOUNTS_RECEIVABLE_PATH = '/dashboard/accounts-receivable';
