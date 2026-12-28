import React from 'react';
import { PendingSalesCard } from './features/pending-sales-card';
import { SaleList } from './features/sale-list';

const SalesPage = async ({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) => {
  const overdue = (await searchParams).status === 'OVERDUE';

  return (
    <div>
      <PendingSalesCard />
      <SaleList key={String(overdue)} initialStatus={overdue ? 'OVERDUE' : undefined} />
    </div>
  );
};

export default SalesPage;
