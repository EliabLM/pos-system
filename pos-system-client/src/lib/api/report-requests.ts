import type { InventoryReportFilters, SalesReportFilters, CustomerReportFilters } from '@/interfaces/reports';
import { api } from './client';
import { callApi } from './call';
import {
  toFinancialQuery,
  toRangeQuery,
  toWebCohorts,
  toWebMovements,
  toWebTopCustomers,
  type FinancialRangeFilters,
} from './reports';

const detailed = (filters: SalesReportFilters) => ({
  ...toRangeQuery(filters),
  ...(filters.period && { period: filters.period }),
});

export const getSalesReport = (filters: SalesReportFilters) =>
  callApi(api.GET('/api/v1/reports/sales/detailed', { params: { query: detailed(filters) } }));

export const getSalesByProduct = async (filters: SalesReportFilters) =>
  (await callApi(api.GET('/api/v1/reports/sales/by-product', { params: { query: toRangeQuery(filters) } }))).data;

export const getSalesByCategory = async (filters: SalesReportFilters) =>
  (
    await callApi(
      api.GET('/api/v1/reports/sales/by-category', {
        params: { query: { ...toRangeQuery(filters), ...(filters.categoryId && { categoryId: filters.categoryId }) } },
      })
    )
  ).data;

export const getSalesByPayment = async (filters: SalesReportFilters) =>
  (
    await callApi(
      api.GET('/api/v1/reports/sales/by-payment-method', {
        params: {
          query: { ...toRangeQuery(filters), ...(filters.paymentMethodId && { paymentMethodId: filters.paymentMethodId }) },
        },
      })
    )
  ).data;

export const getSalesBySeller = async (filters: SalesReportFilters) =>
  (await callApi(api.GET('/api/v1/reports/sales/by-seller', { params: { query: toRangeQuery(filters) } }))).data;

export const getProfitLossReport = (filters: FinancialRangeFilters) =>
  callApi(api.GET('/api/v1/reports/financial/profit-loss', { params: { query: toFinancialQuery(filters) } }));

export const getProfitabilityReport = (filters: FinancialRangeFilters) =>
  callApi(api.GET('/api/v1/reports/financial/profitability', { params: { query: toFinancialQuery(filters) } }));

export const getCashFlowReport = (filters: FinancialRangeFilters) =>
  callApi(api.GET('/api/v1/reports/financial/cash-flow', { params: { query: toFinancialQuery(filters) } }));

const stockFilters = (filters: { productId?: string; categoryId?: string; brandId?: string }) => ({
  ...(filters.productId && { productId: filters.productId }),
  ...(filters.categoryId && { categoryId: filters.categoryId }),
  ...(filters.brandId && { brandId: filters.brandId }),
});

export const getStockStatusReport = () =>
  callApi(api.GET('/api/v1/reports/inventory/stock-status', { params: { query: {} } }));

export const getInventoryValuationReport = () =>
  callApi(api.GET('/api/v1/reports/inventory/valuation', { params: { query: {} } }));

export const getStockMovementsReport = async (filters: InventoryReportFilters) =>
  toWebMovements(
    await callApi(
      api.GET('/api/v1/reports/inventory/movements', {
        params: { query: { ...toRangeQuery(filters), ...(filters.productId && { productId: filters.productId }) } },
      })
    )
  );

export const getInventoryRotationReport = (filters: InventoryReportFilters) => {
  const { from, to } = toRangeQuery(filters);
  return callApi(
    api.GET('/api/v1/reports/inventory/rotation', { params: { query: { from, to, ...stockFilters(filters) } } })
  );
};

export const getCustomerSummary = (filters: CustomerReportFilters) =>
  callApi(api.GET('/api/v1/reports/customers/summary', { params: { query: toRangeQuery(filters) } }));

export const getTopCustomers = async (filters: CustomerReportFilters) =>
  toWebTopCustomers(await callApi(api.GET('/api/v1/reports/customers/top', { params: { query: toRangeQuery(filters) } })));

export const getCustomerSegments = async (filters: CustomerReportFilters) =>
  (await callApi(api.GET('/api/v1/reports/customers/segments', { params: { query: toRangeQuery(filters) } }))).data;

export const getCustomerRetention = (filters: CustomerReportFilters) =>
  callApi(api.GET('/api/v1/reports/customers/retention', { params: { query: toRangeQuery(filters) } }));

export const getCohortAnalysis = async (filters: CustomerReportFilters) =>
  toWebCohorts(
    await callApi(
      api.GET('/api/v1/reports/customers/cohorts', {
        params: { query: filters.storeId ? { storeId: filters.storeId } : {} },
      })
    )
  );

export const getCustomerActivitySegments = async (filters: CustomerReportFilters) =>
  (await callApi(api.GET('/api/v1/reports/customers/activity', { params: { query: toRangeQuery(filters) } }))).data;
