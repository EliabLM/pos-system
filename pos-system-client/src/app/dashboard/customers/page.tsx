import React, { Suspense } from 'react';
import CustomersList from './features/customers-list';

const CustomersPage = () => {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense>
        <CustomersList />
      </Suspense>
    </div>
  );
};

export default CustomersPage;
