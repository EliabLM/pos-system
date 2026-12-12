import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

const JSON_LISTS: Readonly<Record<string, readonly string[]>> = {
  OauthClient: [
    'scopes',
    'clientCredentialsScopes',
    'contacts',
    'redirectUris',
    'postLogoutRedirectUris',
    'grantTypes',
    'responseTypes',
  ],
  OauthResource: ['allowedScopes'],
  OauthConsent: ['resources', 'requestedUserInfoClaims', 'scopes'],
  OauthRefreshToken: ['resources', 'requestedUserInfoClaims', 'scopes'],
  OauthAccessToken: ['resources', 'requestedUserInfoClaims', 'scopes'],
};

const WRITES = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withDbNull(data: unknown, fields: readonly string[]): unknown {
  if (Array.isArray(data)) return data.map((row) => withDbNull(row, fields));
  if (!isRecord(data)) return data;
  const copy: Record<string, unknown> = { ...data };
  for (const field of fields) {
    if (copy[field] === null) copy[field] = Prisma.DbNull;
  }
  return copy;
}

function jsonListNulls(model: string | undefined, operation: string, args: unknown): unknown {
  const fields = model ? JSON_LISTS[model] : undefined;
  if (!fields || !WRITES.has(operation) || !isRecord(args)) return args;
  const next: Record<string, unknown> = { ...args };
  for (const key of ['data', 'create', 'update'] as const) {
    if (key in next) next[key] = withDbNull(next[key], fields);
  }
  return next;
}

export function withJsonListNulls(db: PrismaClient): PrismaClient {
  return db.$extends({
    query: {
      $allOperations({ model, operation, args, query }) {
        return query(jsonListNulls(model, operation, args) as typeof args);
      },
    },
  }) as unknown as PrismaClient;
}
