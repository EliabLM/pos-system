import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

/**
 * Lists of the OAuth server of the assistant (#332) that Better Auth writes as
 * `null` when they are missing. They are `jsonb` columns, and Prisma refuses a
 * bare `null` there: it has to be `Prisma.DbNull`. A missing list is not an
 * empty one (a client without scopes gets the provider's defaults), so `null`
 * stays NULL in the database instead of becoming `[]`.
 */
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

/** Rewrites the `null` lists of a write into `Prisma.DbNull`. */
function jsonListNulls(model: string | undefined, operation: string, args: unknown): unknown {
  const fields = model ? JSON_LISTS[model] : undefined;
  if (!fields || !WRITES.has(operation) || !isRecord(args)) return args;
  const next: Record<string, unknown> = { ...args };
  for (const key of ['data', 'create', 'update'] as const) {
    if (key in next) next[key] = withDbNull(next[key], fields);
  }
  return next;
}

/** The client Better Auth writes through. */
export function withJsonListNulls(db: PrismaClient): PrismaClient {
  return db.$extends({
    query: {
      $allOperations({ model, operation, args, query }) {
        return query(jsonListNulls(model, operation, args) as typeof args);
      },
    },
  }) as unknown as PrismaClient;
}
