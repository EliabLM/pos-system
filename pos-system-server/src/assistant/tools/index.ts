import type { AnyAssistantTool } from '../tool.js';
import { customerDetailTool, searchCustomersTool } from './customers.js';
import {
  confirmTool,
  prepareDepositTool,
  prepareOpeningTool,
  preparePaymentTool,
  prepareSaleTool,
  prepareWithdrawalTool,
} from './operations.js';
import { lowStockTool, searchProductsTool } from './products.js';
import { salesTodayTool } from './sales-today.js';
import { shiftStatusTool } from './shift-status.js';

/** Every tool of the assistant. A new tool is a `defineTool()` listed here (#331). */
export const ASSISTANT_TOOLS: readonly AnyAssistantTool[] = [
  shiftStatusTool as unknown as AnyAssistantTool,
  searchProductsTool as unknown as AnyAssistantTool,
  lowStockTool as unknown as AnyAssistantTool,
  searchCustomersTool as unknown as AnyAssistantTool,
  customerDetailTool as unknown as AnyAssistantTool,
  salesTodayTool as unknown as AnyAssistantTool,
  prepareSaleTool as unknown as AnyAssistantTool,
  preparePaymentTool as unknown as AnyAssistantTool,
  prepareOpeningTool as unknown as AnyAssistantTool,
  prepareDepositTool as unknown as AnyAssistantTool,
  prepareWithdrawalTool as unknown as AnyAssistantTool,
  confirmTool as unknown as AnyAssistantTool,
];
