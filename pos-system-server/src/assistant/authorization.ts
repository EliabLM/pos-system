import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { APIError } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { canConnectOrganization, listConnectableOrganizations } from '@pos/core/assistant';

/**
 * Better Auth as the OAuth 2.1 authorization server of the assistant (#332,
 * spec #331): `mcp()` (the OAuth provider configured for MCP), `jwt()` (signs
 * the access tokens) and `cimd()` (clients identify themselves only with a
 * Client ID Metadata Document; dynamic registration stays off).
 *
 * - PKCE S256 is required by the provider for public clients; tokens are bound
 *   to the `/mcp` resource (RFC 8707) and carry the organization chosen when
 *   connecting (`org`).
 * - Refresh tokens rotate and need `offline_access`.
 * - The consent is stored per organization (its `referenceId`): that is the
 *   assistant connection.
 */

/** Consultar: only the tools that read. */
export const READ_SCOPE = 'pos:read';
/** Operar: read and write. */
export const WRITE_SCOPE = 'pos:write';
export const OFFLINE_SCOPE = 'offline_access';
export const ASSISTANT_SCOPES = [READ_SCOPE, WRITE_SCOPE, OFFLINE_SCOPE] as const;

/** Claim of the access token with the organization of the connection. */
export const ORGANIZATION_CLAIM = 'org';

/** Pages the API serves to connect an assistant (`pages.ts`). Under /api, already routed to the API. */
export const LOGIN_PAGE = '/api/oauth/login';
export const CONSENT_PAGE = '/api/oauth/consent';
export const ORGANIZATION_PAGE = '/api/oauth/organization';

/**
 * Endpoints the plugins mount that the API never serves (404). Clients exist
 * only through their metadata document (CIMD): nobody registers, edits or
 * lists them, or anyone with an account could publish a client named like a
 * real assistant that redirects to their own domain. Consents change only on
 * the consent page. `/token` (from `jwt()`) would hand a JWT to any session.
 * The `/admin/oauth2/*` endpoints are server only already: never over HTTP.
 */
export const ASSISTANT_DISABLED_PATHS = [
  '/token',
  '/oauth2/create-client',
  '/oauth2/update-client',
  '/oauth2/delete-client',
  '/oauth2/client/rotate-secret',
  '/oauth2/client/rotate-keys',
  '/oauth2/get-client',
  '/oauth2/get-clients',
  '/oauth2/update-consent',
];

/** Access tokens are short; the refresh token keeps the assistant connected. */
const ACCESS_TOKEN_SECONDS = 60 * 60;
const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export interface AssistantAuthorizationOptions {
  /** Canonical URL of the MCP server, e.g. https://api.posagil.com/mcp. */
  resource: string;
  /**
   * Transport that fetches the metadata documents of the clients. The default
   * (`@better-auth/cimd/node`) resolves the host once, refuses private,
   * loopback, link-local and cloud-metadata addresses, pins the connection to
   * the address it checked and never follows redirects: a `client_id` cannot
   * make the API reach the internal network (SSRF). Tests pass their own.
   */
  fetchClientMetadata?: ClientMetadataResourceFetch;
}

const stringField = (record: Record<string, unknown>, key: string) =>
  typeof record[key] === 'string' ? record[key] : null;

/** The plugins of the assistant, appended to the API's Better Auth (`auth/auth.ts`). */
export function assistantAuthorizationPlugins({ resource, fetchClientMetadata }: AssistantAuthorizationOptions) {
  return [
    // The session JWT header is not needed: only the OAuth tokens are JWT.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource,
      loginPage: LOGIN_PAGE,
      consentPage: CONSENT_PAGE,
      scopes: [...ASSISTANT_SCOPES],
      // No client_credentials: every token acts for a person.
      grantTypes: ['authorization_code', 'refresh_token'],
      accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
      postLogin: {
        page: ORGANIZATION_PAGE,
        // A person with several organizations chooses one before the consent;
        // with one, the session already works in it.
        shouldRedirect: async ({ user, session, isContinuation }) => {
          const organizations = await listConnectableOrganizations(user.id);
          const active = stringField(session, 'activeOrganizationId');
          const chosen = organizations.some((organization) => organization.id === active);
          if (organizations.length === 1 && chosen) return false;
          return !(isContinuation && chosen);
        },
        // The connection belongs to the organization of the session, which
        // must still be usable by the person: never a consent without one.
        consentReferenceId: async ({ user, session }) => {
          const organizationId = stringField(session, 'activeOrganizationId');
          if (!organizationId || !(await canConnectOrganization(user.id, organizationId))) {
            throw new APIError('FORBIDDEN', { message: 'No tienes acceso a esa organización' });
          }
          return organizationId;
        },
      },
      customAccessTokenClaims: ({ referenceId }) => (referenceId ? { [ORGANIZATION_CLAIM]: referenceId } : {}),
    }),
    cimd({
      fetchClientMetadataResource: fetchClientMetadata ?? fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
    }),
  ];
}
