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
import { createWindowLimiter } from '@pos/core/rate-limit';
import type { ApiAuth } from '../auth/auth.js';
import { ORGANIZATION_CLAIM, READ_SCOPE, WRITE_SCOPE } from './authorization.js';
import type { ConfirmationKeys } from './confirmation-key.js';
import { buildAssistantServer } from './server.js';
import type { AnyAssistantTool, AssistantContext } from './tool.js';

export const ASSISTANT_RATE_LIMIT = { perIp: 300, perConnection: 300, perOrganization: 300, windowMs: 60 * 1000 };

const BODY_LIMIT_BYTES = 100 * 1024;

export interface McpEndpointOptions {
  auth: ApiAuth;
  actors: ActorResolver;
  resource: string;
  tools: readonly AnyAssistantTool[];
  keys: ConfirmationKeys;
  limits?: typeof ASSISTANT_RATE_LIMIT;
  onError?: (error: Error) => void;
}

const metadataUrlOf = (resource: string) => {
  const url = new URL(resource);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
};

function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const tooManyRequests = ({ retryAfterSeconds }: { retryAfterSeconds: number }) =>
  jsonRpcError(429, 'Espera un momento antes de volver a intentar', { 'retry-after': String(retryAfterSeconds) });

const connectionGone = (resource: string) =>
  jsonRpcError(401, 'La conexión del asistente ya no existe. Conéctalo de nuevo.', {
    'www-authenticate': `Bearer error="invalid_token", error_description="connection revoked", resource_metadata="${metadataUrlOf(resource)}"`,
  });

type Claims = Parameters<Parameters<typeof requireMcpAuth>[1]>[1];

const stringClaim = (claims: Claims, name: string) => (typeof claims[name] === 'string' ? claims[name] : null);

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

      const overConnection = perConnection.hit(`${organizationId}:${userId}:${clientId}`);
      if (overConnection) {
        withValidToken.add(request);
        return tooManyRequests(overConnection);
      }

      let context: AssistantContext;
      try {
        const actor = await actors.getConnectionActor({ userId, organizationId });
        const connection = await findAssistantConnection(prisma, actor, clientId);
        if (!connection) return connectionGone(resource);
        const accepted = new Set(connection.scopes);
        const granted = typeof claims.scope === 'string' ? claims.scope.split(' ') : [];
        const scopes = new Set(granted.filter((scope) => accepted.has(scope)));
        context = { actor, connection, scopes, keys };
      } catch (error) {
        if (error instanceof ActorError) return connectionGone(resource);
        throw error;
      }
      withValidToken.add(request);
      const overOrganization = perOrganization.hit(context.actor.organizationId);
      if (overOrganization) return tooManyRequests(overOrganization);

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
