import { EmailReminder } from './email-reminder';
import { useEmailConfirmation, useNoticePreferences } from './use-notices';

export function HomeReminder() {
  const preferences = useNoticePreferences(true);
  const confirmation = useEmailConfirmation(true);
  if (!preferences.data?.dueNoticeEnabled || !confirmation.data?.needsConfirmation) return null;
  return <EmailReminder place="home" email={confirmation.data.email} />;
}
