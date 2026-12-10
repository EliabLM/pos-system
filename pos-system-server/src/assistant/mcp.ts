import { requireMcpAuth } from '@better-auth/mcp';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, hostHeaderValidationResponse } from '@modelcontextprotocol/server';
import type { RequestHandler } from 'express';
import type { ActorResolver } from '@pos/core/actor';
import { ActorError } from '@pos/core/actor-error';
import { findAssistantConnection } from '@pos/core/assistant';
import { prisma } from '@pos/core/db';
import type { ApiAuth } from '../auth/auth.js';
import { ORGANIZATION_CLAIM, READ_SCOPE, WRITE_SCOPE } from './authorization.js';
import { createWindowLimiter } from './rate-limit.js';
import { buildAssistantServer } from './server.js';
import type { AnyAssistantTool, AssistantContext } from './tool.js';

/** Requests per minute, like the rest of the API (300 per minute and IP). */
export const ASSISTANT_RATE_LIMIT = { perConnection: 300, perOrganization: 300, windowMs: 60 * 1000 };

/** The body of an MCP request is small; the same limit as the rest of the API. */
const BODY_LIMIT_BYTES = 100 * 1024;

export interface McpEndpointOptions {
  auth: ApiAuth;
  actors: ActorResolver;
  /** Canonical URL of the MCP server, e.g. https://api.posagil.com/mcp. */
  resource: string;
  tools: readonly AnyAssistantTool[];
  limits?: typeof ASSISTANT_RATE_LIMIT;
  onError?: (error: Error) => void;
}

const metadataUrlOf = (resource: string) => {
  const url = new URL(resource);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
};

/** A JSON-RPC error with its HTTP status, as the MCP transport answers before a server exists. */
function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** The token is valid but its connection is gone: the assistant must connect again. */
const connectionGone = (resource: string) =>
  jsonRpcError(401, 'La conexión del asistente ya no existe. Conéctalo de nuevo.', {
    'www-authenticate': `Bearer error="invalid_token", error_description="connection revoked", resource_metadata="${metadataUrlOf(resource)}"`,
  });

/** The verified payload of the access token. */
type Claims = Parameters<Parameters<typeof requireMcpAuth>[1]>[1];

const stringClaim = (claims: Claims, name: string) => (typeof claims[name] === 'string' ? claims[name] : null);

/**
 * `/mcp` (#332): Streamable HTTP of the MCP 2026-07-28 revision, stateless (a
 * server per request) and modern only (`legacy: 'reject'`). Each request:
 *
 * 1. Host must be the API's (DNS rebinding), before anything else.
 * 2. `requireMcpAuth` checks the bearer JWT (signature, issuer, the `/mcp`
 *    audience, expiry, `pos:read`); without a valid one, 401 with
 *    `WWW-Authenticate` pointing to the protected resource metadata.
 * 3. The actor comes from the token's person and organization, with their
 *    membership today; the connection (the consent) must still exist, and the
 *    scopes are the token's that the connection still accepts.
 * 4. Request limit per connection and per organization.
 */
export function createMcpEndpoint({
  auth,
  actors,
  resource,
  tools,
  limits = ASSISTANT_RATE_LIMIT,
  onError,
}: McpEndpointOptions): RequestHandler {
  const allowedHosts = [new URL(resource).hostname];
  const perConnection = createWindowLimiter(limits.perConnection, limits.windowMs);
  const perOrganization = createWindowLimiter(limits.perOrganization, limits.windowMs);

  const mcp = createMcpHandler(
    ({ authInfo }) => {
      const context = authInfo?.extra?.context as AssistantContext | undefined;
      if (!context) throw new Error('MCP request without its connection');
      return buildAssistantServer(tools, context);
    },
    { legacy: 'reject', maxRequestBodySize: BODY_LIMIT_BYTES, ...(onError ? { onerror: onError } : {}) },
  );

  const authorized = requireMcpAuth(
    auth,
    async (request, claims) => {
      const userId = claims.sub;
      const organizationId = stringClaim(claims, ORGANIZATION_CLAIM);
      const clientId = stringClaim(claims, 'azp');
      if (!userId || !organizationId || !clientId) return connectionGone(resource);

      let context: AssistantContext;
      try {
        // Opens the tenant of the request: what follows (and the tools) sees only this organization.
        const actor = await actors.getConnectionActor({ userId, organizationId });
        const connection = await findAssistantConnection(prisma, actor, clientId);
        if (!connection) return connectionGone(resource);
        // What the token says and what the person accepts today: a token (or a
        // refresh) from before reconnecting with Consultar does not keep Operar.
        const accepted = new Set(connection.scopes);
        const granted = typeof claims.scope === 'string' ? claims.scope.split(' ') : [];
        const scopes = new Set(granted.filter((scope) => accepted.has(scope)));
        context = { actor, connection, scopes };
      } catch (error) {
        // The person left the organization or was deactivated: the connection no longer acts.
        if (error instanceof ActorError) return connectionGone(resource);
        throw error;
      }

      const limited = perConnection.hit(context.connection.id) ?? perOrganization.hit(context.actor.organizationId);
      if (limited) {
        return jsonRpcError(429, 'Espera un momento antes de volver a intentar', {
          'retry-after': String(limited.retryAfterSeconds),
        });
      }

      const authorization = request.headers.get('authorization') ?? '';
      return mcp.fetch(request, {
        authInfo: {
          token: authorization.replace(/^Bearer\s+/i, ''),
          clientId,
          scopes: [...context.scopes],
          resource: new URL(resource),
          extra: { context },
        },
      });
    },
    { resource, requiredScopes: [READ_SCOPE], challengeScopes: [READ_SCOPE, WRITE_SCOPE] },
  );

  const node = toNodeHandler(
    { fetch: async (request) => hostHeaderValidationResponse(request, allowedHosts) ?? authorized(request) },
    { maxRequestBodySize: BODY_LIMIT_BYTES, ...(onError ? { onerror: onError } : {}) },
  );
  return (req, res) => node(req, res);
}
