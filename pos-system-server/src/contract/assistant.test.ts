import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { ASSISTANT_TOOLS } from '../assistant/tools/index.js';
import { readContract } from '../test/contract.js';

/** What `/api/v1/docs` says about the assistant (#337). */
const description = async () =>
  (await readContract(createApp({ checkDatabase: async () => undefined }))).info.description;

/** The text under one `###` heading. */
const section = (text: string, heading: string) => text.split(`### ${heading}\n`)[1]?.split(/\n##/)[0] ?? '';

describe('asistente por MCP en la documentación de la API', () => {
  it('explica cómo autorizarse', async () => {
    const authorization = section(await description(), 'Autorización');

    for (const needed of [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server/api/auth',
      '/api/auth/oauth2/authorize',
      '/api/auth/oauth2/token',
      'S256',
      'Client ID Metadata Document',
      'pos:read',
      'pos:write',
      'offline_access',
    ]) {
      expect(authorization).toContain(needed);
    }
  });

  it('lista cada herramienta del MCP bajo el permiso que pide', async () => {
    const text = await description();
    const read = section(text, 'Herramientas de Consultar');
    const operate = section(text, 'Herramientas de Operar');

    for (const tool of ASSISTANT_TOOLS) {
      expect(tool.access === 'read' ? read : operate).toContain(`- \`${tool.name}\``);
    }
  });

  it('enlaza la guía para conectar Claude', async () => {
    expect(await description()).toContain('docs/features/asistente/conecta-claude.md');
  });
});
