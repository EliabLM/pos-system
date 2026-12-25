export type EmailConfirmationResult = { confirmed: true; email: string | null } | { confirmed: false };

export function emailOfConfirmationToken(token: string): string | null {
  const [, payload] = token.split('.');
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      Array.from(atob(base64), (char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    );
    const claims: unknown = JSON.parse(json);
    if (typeof claims !== 'object' || claims === null || !('email' in claims)) return null;
    return typeof claims.email === 'string' ? claims.email : null;
  } catch {
    return null;
  }
}

export async function confirmEmail(token: string | null): Promise<EmailConfirmationResult> {
  if (!token) return { confirmed: false };
  const response = await fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
    credentials: 'include',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (response.status === 401 || response.status === 400 || response.status === 404) return { confirmed: false };
  if (!response.ok) throw new Error(`verify-email ${response.status}`);
  return { confirmed: true, email: emailOfConfirmationToken(token) };
}
