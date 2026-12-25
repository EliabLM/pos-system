import { EmailConfirmationView } from './email-confirmation-view';

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return <EmailConfirmationView token={typeof token === 'string' ? token : null} />;
}
