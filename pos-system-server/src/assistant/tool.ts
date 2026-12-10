import type { McpServer, CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { ActorError } from '@pos/core/actor-error';
import type { AssistantConnection } from '@pos/core/assistant';
import type { Actor } from '@pos/core/actor-error';
import { RuleError } from '@pos/core/errors';
import { InvalidCursorError } from '@pos/core/pagination';
import { WRITE_SCOPE } from './authorization.js';
import type { ConfirmationKeys } from './confirmation-key.js';

/**
 * A tool of the assistant (#332): the MCP counterpart of `defineRoute()`. Each
 * tool calls a use case of the core with the actor of the connection and
 * answers in two forms, text the assistant can repeat and structured data
 * (amounts in COP, times of Bogotá).
 *
 * - `access: 'read'` tools are annotated read-only and work with Consultar;
 *   `'prepare'` tools (`preparar_*`, #334) need Operar (`pos:write`) but write
 *   nothing, so they are annotated read-only too; `'write'` tools
 *   (`confirmar`) are annotated not idempotent and destructive, and need Operar.
 * - A rule of the core that says no (`RuleError`, `ActorError`, a cursor of no
 *   list) is a tool error the assistant can read, in Spanish; anything else is a
 *   server error.
 */

/** Who calls: the actor and the connection resolved from the access token. */
export interface AssistantContext {
  actor: Actor;
  connection: AssistantConnection;
  /** Scopes of the access token that the connection still accepts. */
  scopes: ReadonlySet<string>;
  /** Signs and reads the confirmation keys of `preparar_*` and `confirmar` (#334). */
  keys: ConfirmationKeys;
}

export interface ToolAnswer<Output> {
  text: string;
  data: Output;
}

export interface AssistantTool<Input extends z.ZodObject, Output extends z.ZodObject> {
  name: string;
  title: string;
  /** For the assistant: when to use it and what it returns. */
  description: string;
  access: 'read' | 'prepare' | 'write';
  input: Input;
  output: Output;
  run: (context: AssistantContext, input: z.output<Input>) => Promise<ToolAnswer<z.output<Output>>>;
}

export const defineTool = <Input extends z.ZodObject, Output extends z.ZodObject>(
  tool: AssistantTool<Input, Output>,
): AssistantTool<Input, Output> => tool;

/** Any tool, for the registry. */
// The registry only forwards each tool's own input to its own `run`.
export type AnyAssistantTool = AssistantTool<z.ZodObject, z.ZodObject>;

export const READ_ONLY_WITH_CONSULTAR =
  'Con el permiso Consultar no puedo registrar nada. Para hacerlo, conecta de nuevo el asistente con el permiso Operar.';

const ANNOTATIONS = {
  read: { readOnlyHint: true, openWorldHint: false },
  prepare: { readOnlyHint: true, openWorldHint: false },
  write: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
} as const satisfies Record<AnyAssistantTool['access'], ToolAnnotations>;

const toolError = (message: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] });

/** Registers the tools on a fresh server of one request. */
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
