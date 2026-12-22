import { authClient } from './auth-client';

export interface SessionPerson {
  name: string;
  email: string;
}

export async function signOut(): Promise<boolean> {
  const { error } = await authClient.signOut();
  if (error) console.error('Logout error:', error);
  return !error;
}

export async function sessionPerson(): Promise<SessionPerson | null> {
  const { data } = await authClient.getSession();
  return data ? { name: data.user.name, email: data.user.email } : null;
}
