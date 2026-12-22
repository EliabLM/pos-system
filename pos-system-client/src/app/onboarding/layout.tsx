import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { RateLimitedNotice } from '@/components/rate-limited-notice';
import { currentAccess, landingFor } from '@/lib/api/access';

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await currentAccess(await headers());
  if (access.kind === 'busy') return <RateLimitedNotice />;
  if (access.kind !== 'onboarding') redirect(landingFor(access) ?? '/auth/login');

  return <>{children}</>;
}
