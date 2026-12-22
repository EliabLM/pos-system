'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export const RETRY_AFTER_MS = 5000;

export function RateLimitedNotice() {
  const router = useRouter();

  useEffect(() => {
    const timer = setTimeout(() => router.refresh(), RETRY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [router]);

  return (
    <div className="flex h-screen w-full items-center justify-center p-6">
      <div role="status" className="flex max-w-sm flex-col items-center gap-2 text-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm font-medium">Hay muchas solicitudes en este momento</p>
        <p className="text-sm text-muted-foreground">Espera un momento, volveremos a intentarlo solos.</p>
      </div>
    </div>
  );
}
