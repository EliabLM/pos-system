import React from 'react';
import Link from 'next/link';
import { IconChevronRight } from '@tabler/icons-react';

interface ReportsLayoutProps {
  children: React.ReactNode;
}

export default function ReportsLayout({
  children,
}: ReportsLayoutProps): React.ReactElement {
  return (
    <div className="@container space-y-1">
      <nav className="flex items-center gap-2 text-sm text-muted-foreground px-4 py-2">
        <Link
          href="/dashboard"
          className="hover:text-foreground transition-colors"
        >
          Panel
        </Link>
        <IconChevronRight className="size-4" />
        <Link
          href="/dashboard/reports"
          className="hover:text-foreground transition-colors"
        >
          Reportes
        </Link>
      </nav>

      <main>{children}</main>
    </div>
  );
}
