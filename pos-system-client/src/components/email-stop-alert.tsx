'use client';

import { IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface EmailStopAlertProps {
  reason: 'BOUNCE' | 'COMPLAINT' | 'SUPPRESSED';
  email: string;
  pending: boolean;
  error: string | null;
  onRetry: () => void;
}

const copy = ({ reason, email }: Pick<EmailStopAlertProps, 'reason' | 'email'>) =>
  reason !== 'COMPLAINT'
    ? {
        title: 'Tu correo rebota',
        body: `Los correos a ${email} no llegan, así que dejamos de enviarte avisos. Revisa que la dirección exista y tenga espacio.`,
      }
    : {
        title: 'Marcaste un aviso como spam',
        body: 'Por eso dejamos de escribirte. Si fue sin querer, toca «Intentar otra vez» y confirma tu correo.',
      };

export function EmailStopAlert(props: EmailStopAlertProps) {
  const { pending, error, onRetry } = props;
  const { title, body } = copy(props);
  return (
    <div
      role="alert"
      data-testid="email-stop-alert"
      className={cn(
        'flex items-center gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm dark:border-red-500/40 dark:bg-red-500/10',
        'max-sm:flex-col max-sm:items-stretch',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:items-start">
        <IconAlertTriangle className="size-4 shrink-0 text-red-600 max-sm:mt-0.5 dark:text-red-400" aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-foreground">{title}</p>
          <p className="break-words text-muted-foreground">{body}</p>
          {error && <p className="break-words text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
      <Button type="button" variant="outline" disabled={pending} onClick={onRetry} className="shrink-0">
        Intentar otra vez
      </Button>
    </div>
  );
}
