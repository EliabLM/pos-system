import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { APIError } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { canConnectOrganization, listConnectableOrganizations } from '@pos/core/assistant';

export const READ_SCOPE = 'pos:read';
export const WRITE_SCOPE = 'pos:write';
export const OFFLINE_SCOPE = 'offline_access';
export const ASSISTANT_SCOPES = [READ_SCOPE, WRITE_SCOPE, OFFLINE_SCOPE] as const;

export const ORGANIZATION_CLAIM = 'org';

export const LOGIN_PAGE = '/api/oauth/login';
export const CONSENT_PAGE = '/api/oauth/consent';
export const ORGANIZATION_PAGE = '/api/oauth/organization';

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
  '/oauth2/delete-consent',
];

const ACCESS_TOKEN_SECONDS = 60 * 60;
const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export interface AssistantAuthorizationOptions {
  resource: string;
  fetchClientMetadata?: ClientMetadataResourceFetch;
}

const stringField = (record: Record<string, unknown>, key: string) =>
  typeof record[key] === 'string' ? record[key] : null;

export function assistantAuthorizationPlugins({ resource, fetchClientMetadata }: AssistantAuthorizationOptions) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource,
      loginPage: LOGIN_PAGE,
      consentPage: CONSENT_PAGE,
      scopes: [...ASSISTANT_SCOPES],
      grantTypes: ['authorization_code', 'refresh_token'],
      accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
      postLogin: {
        page: ORGANIZATION_PAGE,
        shouldRedirect: async ({ user, session, isContinuation }) => {
          const organizations = await listConnectableOrganizations(user.id);
          const active = stringField(session, 'activeOrganizationId');
          const chosen = organizations.some((organization) => organization.id === active);
          if (organizations.length === 1 && chosen) return false;
          return !(isContinuation && chosen);
        },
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
