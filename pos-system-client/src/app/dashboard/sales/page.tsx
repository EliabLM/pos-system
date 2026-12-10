import React from 'react';
import { PendingSalesCard } from './features/pending-sales-card';
import { SaleList } from './features/sale-list';

const SalesPage = () => {
  return (
    <div>
      <PendingSalesCard />
      <SaleList />
    </div>
  );
};

export default SalesPage;
