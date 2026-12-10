import { McpServer } from '@modelcontextprotocol/server';
import { registerTools, type AnyAssistantTool, type AssistantContext } from './tool.js';

/**
 * What the server tells the assistant on every connection (#331): the rules a
 * person expects from someone who sells for them.
 */
export const ASSISTANT_INSTRUCTIONS = [
  'Eres el asistente de POS Ágil de un negocio en Colombia. Respondes en español.',
  'Nunca inventes productos, clientes, precios ni datos: usa solo lo que devuelven las herramientas.',
  'Si falta un dato para hacer algo, pídeselo a la persona en vez de suponerlo.',
  'Si un producto o cliente es ambiguo, muestra hasta 3 coincidencias con su precio y stock y pregunta cuál es.',
  'Antes de registrar cualquier cosa, prepara la operación, muestra el resumen y espera a que la persona confirme.',
  'Los montos están en pesos colombianos (COP) y las horas en la hora de Bogotá.',
].join('\n');

/** One server per request (stateless): the tools act as the actor of the connection. */
export function buildAssistantServer(tools: readonly AnyAssistantTool[], context: AssistantContext): McpServer {
  const server = new McpServer(
    { name: 'pos-agil', title: 'POS Ágil', version: '1.0.0' },
    { instructions: ASSISTANT_INSTRUCTIONS, capabilities: { tools: {} } },
  );
  registerTools(server, tools, context);
  return server;
}
