'use client';

import { useEffect, useState } from 'react';

import { useDashboardUpdatedAt } from '@/hooks/useDashboard';
import { updatedAgo } from '@/lib/refresh';

export function DashboardFreshness() {
  const updatedAt = useDashboardUpdatedAt();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!updatedAt) return null;

  return (
    <span className="text-xs tabular-nums text-muted-foreground">
      {updatedAgo(updatedAt, now)}
    </span>
  );
}
