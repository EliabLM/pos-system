import type { AnyAssistantTool } from '../tool.js';
import { accountsReceivableTool } from './accounts-receivable.js';
import { accountsPayableTool } from './accounts-payable.js';
import { customerDetailTool, searchCustomersTool } from './customers.js';
import {
  confirmTool,
  prepareDecisionTool,
  prepareDepositTool,
  prepareOpeningTool,
  preparePaymentTool,
  prepareReceiptTool,
  prepareSaleTool,
  prepareWithdrawalTool,
} from './operations.js';
import { loansTool } from './loans.js';
import { pendingPurchasesTool } from './pending-purchases.js';
import { pendingSalesTool } from './pending-sales.js';
import { lowStockTool, searchProductsTool } from './products.js';
import { salesSummaryTool } from './sales-summary.js';
import { salesTodayTool } from './sales-today.js';
import { shiftStatusTool } from './shift-status.js';
import { stockAlertsTool } from './stock-alerts.js';

export const ASSISTANT_TOOLS: readonly AnyAssistantTool[] = [
  shiftStatusTool as unknown as AnyAssistantTool,
  searchProductsTool as unknown as AnyAssistantTool,
  lowStockTool as unknown as AnyAssistantTool,
  searchCustomersTool as unknown as AnyAssistantTool,
  customerDetailTool as unknown as AnyAssistantTool,
  salesTodayTool as unknown as AnyAssistantTool,
  salesSummaryTool as unknown as AnyAssistantTool,
  stockAlertsTool as unknown as AnyAssistantTool,
  pendingPurchasesTool as unknown as AnyAssistantTool,
  accountsReceivableTool as unknown as AnyAssistantTool,
  accountsPayableTool as unknown as AnyAssistantTool,
  loansTool as unknown as AnyAssistantTool,
  pendingSalesTool as unknown as AnyAssistantTool,
  prepareSaleTool as unknown as AnyAssistantTool,
  preparePaymentTool as unknown as AnyAssistantTool,
  prepareOpeningTool as unknown as AnyAssistantTool,
  prepareDepositTool as unknown as AnyAssistantTool,
  prepareWithdrawalTool as unknown as AnyAssistantTool,
  prepareDecisionTool as unknown as AnyAssistantTool,
  prepareReceiptTool as unknown as AnyAssistantTool,
  confirmTool as unknown as AnyAssistantTool,
];
