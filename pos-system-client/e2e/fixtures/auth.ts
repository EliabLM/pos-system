import { Page, expect } from '@playwright/test';

export interface Credentials {
  email: string;
  password: string;
}

export const OWNER: Credentials = { email: 'propietario@pos.test', password: 'Propietario123!' };
export const ADMIN: Credentials = { email: 'administrador@pos.test', password: 'Administrador123!' };
export const CONFLICT: Credentials = { email: 'conflict@pos.test', password: 'Conflict123!' };
export const LOCK: Credentials = { email: 'lock@pos.test', password: 'Lock123!' };
export const TURNO: Credentials = { email: 'turno@pos.test', password: 'Turno123!' };

export const isSessionCookie = (name: string): boolean => /(^|\.)session_token$/.test(name);

export async function ownClientIp(page: Page): Promise<void> {
  const octet = (): number => 1 + Math.floor(Math.random() * 254);
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.${octet()}.${octet()}.${octet()}` });
}

export async function loginUI(page: Page, creds: Credentials, expectedPath = '/dashboard'): Promise<void> {
  await ownClientIp(page);
  await page.goto('/auth/login');

  await page.getByLabel(/correo electrónico/i).fill(creds.email);
  await page.getByLabel(/^contraseña$/i).fill(creds.password);

  await page.getByRole('button', { name: /iniciar sesión/i }).click();

  await page.waitForURL(`**${expectedPath}`, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(new RegExp(`${escapeRegex(expectedPath)}(\\?|$)`));

  if (expectedPath.startsWith('/dashboard')) {
    await expect(page.getByRole('button', { name: 'Menú de usuario' })).toBeVisible();
  }
}

export async function loginAs(page: Page, creds: Credentials): Promise<void> {
  await ownClientIp(page);
  const all = await page.context().cookies();
  const existing = all.filter((c) => isSessionCookie(c.name));
  if (existing.length > 0 && existing[0].value) {
    const res = await page.goto('/dashboard');
    if (res && res.ok() && !res.url().includes('/auth/login')) return;
  }
  await loginUI(page, creds);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}