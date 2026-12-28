'use client';

import { useState } from 'react';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DashboardKpis } from './features/dashboard-kpis';
import { DashboardSalesChart } from './features/dashboard-sales-chart';
import { DashboardStockAlerts } from './features/dashboard-stock-alerts';
import { DashboardTopProducts } from './features/dashboard-top-products';
import { DashboardCashStatus } from './features/dashboard-cash-status';
import { DashboardAccountsPayable } from './features/dashboard-accounts-payable';
import { DashboardAccountsReceivable } from './features/dashboard-accounts-receivable';
import { DashboardLoans } from './features/dashboard-loans';
import { DashboardBelowCost } from './features/dashboard-below-cost';
import { EmailConfirmationNotice } from '@/components/email-confirmation-notice';
import { useInvalidateDashboard } from '@/hooks/useDashboard';

export default function DashboardPage() {
  const [selectedStoreId, setSelectedStoreId] = useState<string | undefined>(undefined);
  const invalidateDashboard = useInvalidateDashboard();

  return (
    <div className="flex flex-col gap-4 sm:gap-6 p-4 sm:p-6">
      <DashboardHeader
        onRefresh={invalidateDashboard}
        selectedStoreId={selectedStoreId}
        onStoreChange={setSelectedStoreId}
      />

      <EmailConfirmationNotice variant="panel" />

      <DashboardKpis selectedStoreId={selectedStoreId} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2">
          <DashboardSalesChart selectedStoreId={selectedStoreId} />
        </div>
        <div className="lg:col-span-1 flex flex-col gap-4 sm:gap-6">
          <DashboardAccountsReceivable selectedStoreId={selectedStoreId} />
          <DashboardAccountsPayable />
          <DashboardLoans />
          <DashboardStockAlerts selectedStoreId={selectedStoreId} />
          <DashboardBelowCost />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <DashboardTopProducts selectedStoreId={selectedStoreId} />
        <DashboardCashStatus selectedStoreId={selectedStoreId} />
      </div>
    </div>
  );
}
