import type { Metadata } from 'next';
import { NoticeUnsubscribeView } from './notice-unsubscribe-view';

export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } };

export default async function NoticeUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return <NoticeUnsubscribeView token={typeof token === 'string' ? token : null} />;
}
