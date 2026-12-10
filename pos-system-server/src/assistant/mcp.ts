import { requireMcpAuth } from '@better-auth/mcp';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, hostHeaderValidationResponse } from '@modelcontextprotocol/server';
import type { RequestHandler } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import type { ActorResolver } from '@pos/core/actor';
import { ActorError } from '@pos/core/actor-error';
import { findAssistantConnection } from '@pos/core/assistant';
import { recordAssistantUse } from '@pos/core/assistant-connections';
import { prisma } from '@pos/core/db';
import type { ApiAuth } from '../auth/auth.js';
import { ORGANIZATION_CLAIM, READ_SCOPE, WRITE_SCOPE } from './authorization.js';
import type { ConfirmationKeys } from './confirmation-key.js';
import { createWindowLimiter } from '../shared/infra/http/windowLimiter.js';
import { buildAssistantServer } from './server.js';
import type { AnyAssistantTool, AssistantContext } from './tool.js';

/**
 * Requests per minute, like the rest of the API (300). `perIp` counts only what
 * arrives without a valid token: one assistant serves many organizations from
 * the same IPs, so with a token the count is per connection and organization.
 */
export const ASSISTANT_RATE_LIMIT = { perIp: 300, perConnection: 300, perOrganization: 300, windowMs: 60 * 1000 };

/** The body of an MCP request is small; the same limit as the rest of the API. */
const BODY_LIMIT_BYTES = 100 * 1024;

export interface McpEndpointOptions {
  auth: ApiAuth;
  actors: ActorResolver;
  /** Canonical URL of the MCP server, e.g. https://api.posagil.com/mcp. */
  resource: string;
  tools: readonly AnyAssistantTool[];
  /** Confirmation keys of the tools that write (#334). */
  keys: ConfirmationKeys;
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

const tooManyRequests = ({ retryAfterSeconds }: { retryAfterSeconds: number }) =>
  jsonRpcError(429, 'Espera un momento antes de volver a intentar', { 'retry-after': String(retryAfterSeconds) });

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
 * 3. Request limit per connection, before reading the database.
 * 4. The actor comes from the token's person and organization, with their
 *    membership today; the connection (the consent) must still exist, and the
 *    scopes are the token's that the connection still accepts.
 * 5. Request limit per organization, only for connections that still exist.
 *    What passes it is the connection's last use.
 *
 * What does not get past 1, 2 or 4 counts against the IP it comes from (the
 * `x-real-ip` that `forwardClientIp` writes) instead of the API's limit, which
 * does not see `/mcp`: a valid token enters even with its IP's budget spent.
 */
export function createMcpEndpoint({
  auth,
  actors,
  resource,
  tools,
  keys,
  limits = ASSISTANT_RATE_LIMIT,
  onError,
}: McpEndpointOptions): RequestHandler {
  const allowedHosts = [new URL(resource).hostname];
  const perIp = createWindowLimiter(limits.perIp, limits.windowMs);
  /** Requests that arrived with a valid token of a connection: they do not count against their IP. */
  const withValidToken = new WeakSet<Request>();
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

      // The claims are signed: they say which connection this is before asking the database.
      const overConnection = perConnection.hit(`${organizationId}:${userId}:${clientId}`);
      if (overConnection) {
        withValidToken.add(request);
        return tooManyRequests(overConnection);
      }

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
        context = { actor, connection, scopes, keys };
      } catch (error) {
        // The person left the organization or was deactivated: the connection no longer acts.
        if (error instanceof ActorError) return connectionGone(resource);
        throw error;
      }
      withValidToken.add(request);
      const overOrganization = perOrganization.hit(context.actor.organizationId);
      if (overOrganization) return tooManyRequests(overOrganization);

      // «Último uso» in Asistentes conectados (#336). It only informs: failing
      // to write it is logged and the request goes on.
      try {
        await recordAssistantUse(prisma, context.connection.id);
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error(String(error)));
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

  const limited = async (request: Request) => {
    const response = hostHeaderValidationResponse(request, allowedHosts) ?? (await authorized(request));
    if (withValidToken.has(request)) return response;
    const overIp = perIp.hit(ipKeyGenerator(request.headers.get('x-real-ip') ?? ''));
    return overIp ? tooManyRequests(overIp) : response;
  };

  const node = toNodeHandler(
    { fetch: limited },
    { maxRequestBodySize: BODY_LIMIT_BYTES, ...(onError ? { onerror: onError } : {}) },
  );
  return (req, res) => node(req, res);
}
