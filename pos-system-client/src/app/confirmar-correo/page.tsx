import type { Metadata } from 'next';
import { EmailConfirmationView } from './email-confirmation-view';

export const metadata: Metadata = { referrer: 'no-referrer' };

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return <EmailConfirmationView token={typeof token === 'string' ? token : null} />;
}
