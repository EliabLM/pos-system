import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { RateLimitedNotice } from '@/components/rate-limited-notice';
import { currentAccess, landingFor } from '@/lib/api/access';

export default async function Home() {
  const path = landingFor(await currentAccess(await headers()));
  if (!path) return <RateLimitedNotice />;
  redirect(path);
}
