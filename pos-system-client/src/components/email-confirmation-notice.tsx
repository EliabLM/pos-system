'use client';

import { useState } from 'react';
import { useNoticePreferences } from '@/hooks/useNoticePreferences';
import { useEmailConfirmation, useResendEmailConfirmation } from '@/hooks/useEmailConfirmation';
import { retryTimeText } from '@/lib/api/email-confirmation';
import { EmailConfirmationReminder, type ReminderOutcome } from './email-confirmation-reminder';
import { EmailStopAlert } from './email-stop-alert';

const SENT_MESSAGE = {
  panel: 'Enlace enviado.',
  profile: 'Enlace enviado. Revisa tu correo, también en spam.',
} as const;

const REOPENED_MESSAGE = 'Confirmación enviada.';

export function EmailConfirmationNotice({ variant }: { variant: 'panel' | 'profile' }) {
  const confirmation = useEmailConfirmation();
  const preferences = useNoticePreferences();
  const [reopening, setReopening] = useState(false);
  const stoppedBy = confirmation.data?.stoppedBy ?? null;
  const resend = useResendEmailConfirmation(stoppedBy ? REOPENED_MESSAGE : SENT_MESSAGE[variant]);

  const wanted = preferences.data?.available === true && preferences.data.dueNoticeEnabled;
  if (!wanted || !confirmation.data) return null;

  const result = resend.data;
  const retryAt = result?.kind === 'limit' && result.retryAfterSeconds !== null ? retryTimeText(result.retryAfterSeconds) : null;
  const limitText =
    result?.kind === 'limit' ? `Ya pediste varios enlaces. Podrás pedir otro ${retryAt ? `a las ${retryAt}` : 'en un rato.'}` : null;

  if (stoppedBy) {
    if (variant !== 'profile') return null;
    return (
      <EmailStopAlert
        reason={stoppedBy}
        email={confirmation.data.email}
        pending={resend.isPending}
        error={limitText ?? (resend.isError ? resend.error.message : null)}
        onRetry={() => {
          setReopening(true);
          resend.mutate();
        }}
      />
    );
  }
  if (!confirmation.data.needsConfirmation) return null;

  const outcome: ReminderOutcome =
    result?.kind === 'limit'
      ? { kind: 'limit', retryAt }
      : result?.kind === 'sent'
        ? reopening
          ? { kind: 'reopened' }
          : { kind: 'sent' }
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
