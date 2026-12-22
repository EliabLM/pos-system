import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { RateLimitedNotice } from '@/components/rate-limited-notice';
import { currentAccess, landingFor } from '@/lib/api/access';
import DashboardShell from './dashboard-shell';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const access = await currentAccess(await headers());
  if (access.kind === 'busy') return <RateLimitedNotice />;
  if (access.kind !== 'member') redirect(landingFor(access) ?? '/auth/login');
  return <DashboardShell role={access.role}>{children}</DashboardShell>;
}
