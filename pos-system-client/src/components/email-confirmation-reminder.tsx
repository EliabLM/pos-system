'use client';

import { IconMail } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ReminderOutcome =
  | { kind: 'idle' }
  | { kind: 'sent' }
  | { kind: 'reopened' }
  | { kind: 'limit'; retryAt: string | null };

export interface ReminderProps {
  variant: 'panel' | 'profile';
  email: string;
  outcome: ReminderOutcome;
  pending: boolean;
  error: string | null;
  onResend: () => void;
}

const copy = ({ variant, email, outcome }: Pick<ReminderProps, 'variant' | 'email' | 'outcome'>) => {
  const panel = variant === 'panel';
  const confirmTitle = panel ? 'Confirma tu correo para recibir el aviso de vencimientos' : 'Falta confirmar tu correo';
  if (outcome.kind === 'reopened') {
    return { title: 'Falta confirmar tu correo', body: `Te enviamos una confirmación nueva a ${email}. Al abrirla vuelven los avisos.` };
  }
  if (outcome.kind === 'sent') return { title: confirmTitle, body: `Te enviamos un enlace nuevo a ${email}. Dura 7 días.` };
  if (outcome.kind === 'limit') {
    const when = outcome.retryAt ? `a las ${outcome.retryAt}` : 'en un rato.';
    return panel
      ? { title: confirmTitle, body: `Ya pediste varios enlaces. Podrás pedir otro ${when}${when.endsWith('.') ? '' : '.'}` }
      : {
          title: 'Ya pediste varios enlaces',
          body: `Podrás pedir otro ${when}${when.endsWith('.') ? '' : '.'} Mientras tanto, busca el último en tu correo, también en spam.`,
        };
  }
  return {
    title: confirmTitle,
    body: panel
      ? `Te enviamos el enlace a ${email}. Si no lo encuentras, revisa spam o pide otro.`
      : `Te enviamos el enlace a ${email}. Hasta que lo abras no te llega el aviso.`,
  };
};

export function EmailConfirmationReminder(props: ReminderProps) {
  const { variant, outcome, pending, error, onResend } = props;
  const { title, body } = copy(props);
  return (
    <div
      role="status"
      data-testid={`email-confirmation-reminder-${variant}`}
      className={cn(
        'flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10',
        'max-sm:flex-col max-sm:items-stretch',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <IconMail className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-foreground">{title}</p>
          <p className="break-words text-muted-foreground">{body}</p>
          {error && <p className="break-words text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
      {outcome.kind === 'idle' && (
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onResend} className="shrink-0">
          Reenviar
        </Button>
      )}
    </div>
  );
}
