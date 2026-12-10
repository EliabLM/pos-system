import { OFFLINE_SCOPE, READ_SCOPE, WRITE_SCOPE } from '../assistant/authorization.js';
import { ASSISTANT_TOOLS } from '../assistant/tools/index.js';
import type { AnyAssistantTool } from '../assistant/tool.js';

/**
 * The assistant over MCP in the API's documentation (#337). OAuth and MCP are
 * their own protocols, outside the paths of the contract, so they are written
 * in its description; the catalog comes from the tools the server registers.
 */
const REPOSITORY = 'https://github.com/EliabLM/pos-system/blob/main';

const catalog = (tools: readonly AnyAssistantTool[]) =>
  tools.map((tool) => `- \`${tool.name}\`: ${tool.description}`).join('\n');

export const assistantDescription = () => `## Asistente (MCP)

Un asistente de IA, como Claude, consulta y opera una organización por MCP en \`/mcp\`, en nombre de una persona y
con su rol. Habla la revisión 2026-07-28 (Streamable HTTP sin estado; el transporte antiguo se rechaza).
Para quien lo usa: [Conecta Claude a POS Ágil](${REPOSITORY}/docs/features/asistente/conecta-claude.md).

### Autorización

OAuth 2.1. La cookie de sesión de \`/api/v1\` no sirve en \`/mcp\`.

1. \`POST /mcp\` sin token responde 401 con \`WWW-Authenticate\`, que apunta a los metadatos del recurso.
2. \`GET /.well-known/oauth-protected-resource/mcp\` (RFC 9728) da el recurso, el servidor de autorización y los alcances.
3. \`GET /.well-known/oauth-authorization-server/api/auth\` (RFC 8414) da los metadatos del servidor de autorización.
4. El \`client_id\` es la URL HTTPS del Client ID Metadata Document del asistente. No hay registro dinámico.
5. \`GET /api/auth/oauth2/authorize\` con PKCE (\`S256\`), \`resource\` igual a la URL de \`/mcp\` y los alcances
   \`${READ_SCOPE}\` (Consultar), \`${WRITE_SCOPE}\` (Operar) y \`${OFFLINE_SCOPE}\` (para recibir un refresh token).
6. La persona inicia sesión, elige la organización si tiene varias y acepta con Consultar u Operar, o rechaza.
7. \`POST /api/auth/oauth2/token\` entrega un access token de 1 hora y un refresh token de 30 días que rota.
8. Cada petición a \`/mcp\` lleva \`Authorization: Bearer <token>\`.

La conexión vale para una organización. Si se borra, o la persona pierde su membresía, la siguiente petición es 401
aunque el token no haya vencido. Con un token válido se admiten 300 peticiones por minuto por conexión y 300 por
organización; después, 429 con \`Retry-After\`.

### Herramientas de Consultar

Piden \`${READ_SCOPE}\` y no escriben. Cada respuesta trae texto y datos estructurados, en pesos colombianos y hora
de Bogotá; los parámetros de cada una están en \`tools/list\`. Una regla que dice que no llega como resultado con
\`isError\` y el motivo en español.

${catalog(ASSISTANT_TOOLS.filter((tool) => tool.access === 'read'))}

### Herramientas de Operar

Piden además \`${WRITE_SCOPE}\`. Toda escritura va en dos pasos: \`preparar_*\` valida sin escribir y devuelve el
resumen y una clave; \`confirmar\` recibe solo esa clave, que vence a los 10 minutos, y registra. Confirmar dos veces
la misma clave no duplica nada ([ADR 0004](${REPOSITORY}/docs/adr/0004-mcp-tercera-entrada-con-confirmacion-en-dos-pasos.md)).

${catalog(ASSISTANT_TOOLS.filter((tool) => tool.access !== 'read'))}`;
