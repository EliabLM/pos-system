import type { AnyAssistantTool } from '../tool.js';
import { shiftStatusTool } from './shift-status.js';

/** Every tool of the assistant. A new tool is a `defineTool()` listed here (#331). */
export const ASSISTANT_TOOLS: readonly AnyAssistantTool[] = [shiftStatusTool as unknown as AnyAssistantTool];
