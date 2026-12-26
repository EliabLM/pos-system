'use client';

import { useNoticePreferences } from '@/hooks/useNoticePreferences';
import { useEmailConfirmation, useResendEmailConfirmation } from '@/hooks/useEmailConfirmation';
import { retryTimeText } from '@/lib/api/email-confirmation';
import { EmailConfirmationReminder, type ReminderOutcome } from './email-confirmation-reminder';

const SENT_MESSAGE = {
  panel: 'Enlace enviado.',
  profile: 'Enlace enviado. Revisa tu correo, también en spam.',
} as const;

export function EmailConfirmationNotice({ variant }: { variant: 'panel' | 'profile' }) {
  const confirmation = useEmailConfirmation();
  const preferences = useNoticePreferences();
  const resend = useResendEmailConfirmation(SENT_MESSAGE[variant]);

  const wanted = preferences.data?.available === true && preferences.data.dueNoticeEnabled;
  if (!wanted || !confirmation.data?.needsConfirmation) return null;

  const result = resend.data;
  const outcome: ReminderOutcome =
    result?.kind === 'limit'
      ? { kind: 'limit', retryAt: result.retryAfterSeconds === null ? null : retryTimeText(result.retryAfterSeconds) }
      : result?.kind === 'sent'
        ? { kind: 'sent' }
        : { kind: 'idle' };

  return (
    <EmailConfirmationReminder
      variant={variant}
      email={confirmation.data.email}
      outcome={outcome}
      pending={resend.isPending}
      error={resend.isError ? resend.error.message : null}
      onResend={() => resend.mutate()}
    />
  );
}
