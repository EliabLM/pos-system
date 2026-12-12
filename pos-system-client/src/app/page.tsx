import { redirect } from 'next/navigation';
import { ActorError, getActor } from '@/lib/auth/actor';

async function landingPath(): Promise<string> {
  try {
    await getActor();
    return '/dashboard';
  } catch (error) {
    if (error instanceof ActorError && error.code === 'FORBIDDEN') return '/onboarding';
    if (error instanceof ActorError) return '/auth/login';
    throw error;
  }
}

export default async function Home() {
  redirect(await landingPath());
}
