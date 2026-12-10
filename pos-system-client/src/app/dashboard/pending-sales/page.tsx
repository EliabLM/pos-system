import React from 'react';
import { SalesToApprove } from './features/sales-to-approve';

const PendingSalesPage = () => {
  return (
    <div className="flex flex-1 flex-col">
      <SalesToApprove />
    </div>
  );
};

export default PendingSalesPage;
