'use client';

import Link from 'next/link';
import { IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
import { useCreditWarning } from '@/hooks/useCreditWarning';
import { CREDIT_WARNING_ERROR, creditWarningOf, creditWarningState, creditWarningText } from './credit-warning';

function CreditWarningBody({
  customerId,
  credit,
  forApproval,
}: {
  customerId: string | null;
  credit: boolean;
  forApproval: boolean;
}) {
  const query = useCreditWarning(customerId, credit);
  const state = creditWarningState({
    credit,
    customerId,
    isLoading: query.isPending,
    isError: query.isError,
    isPlaceholderData: query.isPlaceholderData,
    data: query.data,
  });
  if (state === 'none') return null;
  if (state === 'checking') {
    return (
      <p className="text-xs text-muted-foreground" data-testid="credit-warning-checking">
        Revisando si debe algo...
      </p>
    );
  }
  if (state === 'error') {
    return (
      <p
        className="flex items-start gap-2 text-xs text-muted-foreground"
        data-testid="credit-warning-error"
      >
        <IconInfoCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {CREDIT_WARNING_ERROR}
      </p>
    );
  }
  const warning = creditWarningOf(query.data);
  if (!warning || !customerId) return null;
  const { title, hint } = creditWarningText(warning, forApproval);
  return (
    <div
      data-testid="credit-warning"
      className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
    >
      <IconAlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p>
          {hint}{' '}
          <Link
            href={`/dashboard/accounts-receivable/${customerId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            Ver cuenta<span className="sr-only"> (se abre en otra pestaña)</span>
          </Link>
        </p>
      </div>
    </div>
  );
}

export function CreditWarningNotice(props: { customerId: string | null; credit: boolean; forApproval: boolean }) {
  return (
    <div role="status" aria-live="polite">
      <CreditWarningBody {...props} />
    </div>
  );
}
