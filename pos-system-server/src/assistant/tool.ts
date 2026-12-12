import type { McpServer, CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { ActorError } from '@pos/core/actor-error';
import type { AssistantConnection } from '@pos/core/assistant';
import type { Actor } from '@pos/core/actor-error';
import { RuleError } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { WRITE_SCOPE } from './authorization.js';
import type { ConfirmationKeys } from './confirmation-key.js';

export interface AssistantContext {
  actor: Actor;
  connection: AssistantConnection;
  scopes: ReadonlySet<string>;
  keys: ConfirmationKeys;
}

export interface ToolAnswer<Output> {
  text: string;
  data: Output;
}

export interface AssistantTool<Input extends z.ZodObject, Output extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  access: 'read' | 'prepare' | 'write';
  input: Input;
  output: Output;
  run: (context: AssistantContext, input: z.output<Input>) => Promise<ToolAnswer<z.output<Output>>>;
}

export const defineTool = <Input extends z.ZodObject, Output extends z.ZodObject>(
  tool: AssistantTool<Input, Output>,
): AssistantTool<Input, Output> => tool;

export type AnyAssistantTool = AssistantTool<z.ZodObject, z.ZodObject>;

export const READ_ONLY_WITH_CONSULTAR =
  'Con el permiso Consultar no puedo registrar nada. Para hacerlo, conecta de nuevo el asistente con el permiso Operar.';

const ANNOTATIONS = {
  read: { readOnlyHint: true, openWorldHint: false },
  prepare: { readOnlyHint: true, openWorldHint: false },
  write: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
} as const satisfies Record<AnyAssistantTool['access'], ToolAnnotations>;

const toolError = (message: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] });

export function registerTools(server: McpServer, tools: readonly AnyAssistantTool[], context: AssistantContext): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        outputSchema: tool.output,
        annotations: { title: tool.title, ...ANNOTATIONS[tool.access] },
      },
      async (input: unknown): Promise<CallToolResult> => {
        if (tool.access !== 'read' && !context.scopes.has(WRITE_SCOPE)) return toolError(READ_ONLY_WITH_CONSULTAR);
        try {
          const answer = await tool.run(context, tool.input.parse(input));
          return { content: [{ type: 'text', text: answer.text }], structuredContent: answer.data };
        } catch (error) {
          if (error instanceof RuleError || error instanceof ActorError || error instanceof InvalidCursorError) {
            return toolError(error.message);
          }
          throw error;
        }
      },
    );
  }
}
