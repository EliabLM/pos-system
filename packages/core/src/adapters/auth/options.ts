import bcrypt from 'bcrypt';
import type { BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware, getIP, isAPIError } from 'better-auth/api';
import { organization } from 'better-auth/plugins/organization';
import { createAccessControl } from 'better-auth/plugins/access';
import { SIGN_IN_DENIED_CODE } from '../../domain/auth-messages.js';
import {
  InvalidEmailError,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateEmail,
  validatePassword,
} from '../../domain/validation.js';

export { assertAuthEnv } from './env.js';

export interface SignInDenial {
  status: 'UNAUTHORIZED' | 'FORBIDDEN';
  message: string;
}

export interface AuthOptionsInput {
  database: BetterAuthOptions['database'];
  secret: string | undefined;
  baseURL: string | undefined;
  secureCookies: boolean | undefined;
  signInMaxAttempts: number;
  signUpMaxAttempts?: number;
  generateId: false | 'uuid';
  canSignIn: (userId: string) => Promise<SignInDenial | null>;
  activeOrganizationFor: (userId: string) => Promise<string | null>;
  canAcceptInvitation: (input: { userId: string; organizationId: string }) => Promise<SignInDenial | null>;
  onInvitationAccepted?: (input: {
    memberId: string;
    invitationId: string;
    inviterId: string;
  }) => Promise<void>;
  onSessionCreated?: (session: AuthSessionInfo) => Promise<void>;
  onSignInFailed?: (attempt: FailedSignIn) => Promise<void>;
  onSignOut?: (session: AuthSessionInfo) => Promise<void>;
}

export interface AuthSessionInfo {
  id: string;
  userId: string;
  activeOrganizationId?: unknown;
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
}

export type SignInFailure = 'INVALID_CREDENTIALS' | 'ACCESS_DENIED';

export interface FailedSignIn {
  email: string;
  failure: SignInFailure;
  ipAddress: string | null;
  userAgent: string | null;
}

const SIGN_IN_PATH = '/sign-in/email';

function failedSignIn(returned: unknown): SignInFailure | null {
  if (!isAPIError(returned)) return null;
  if (returned.body?.code === SIGN_IN_DENIED_CODE) return 'ACCESS_DENIED';
  return returned.statusCode === 401 ? 'INVALID_CREDENTIALS' : null;
}

export const SIGN_IN_WINDOW_SECONDS = 60;
export const SIGN_UP_WINDOW_SECONDS = 10;

export const CLIENT_IP_HEADERS = ['x-real-ip', 'x-forwarded-for'];

export function secureCookiesFromEnv(value: string | undefined): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

export const INVITATION_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;

const accessControl = createAccessControl({ invitation: ['create', 'cancel'] } as const);
export const ORGANIZATION_ROLES = {
  OWNER: accessControl.newRole({ invitation: ['create', 'cancel'] }),
  ADMIN: accessControl.newRole({ invitation: [] }),
};

const HTTP_ORGANIZATION_PATHS = new Set(['/organization/accept-invitation']);
const SERVER_ORGANIZATION_PATHS = new Set([
  '/organization/invite-member',
  '/organization/cancel-invitation',
  '/organization/accept-invitation',
]);

function checkOrganizationPath(path: string, fromHttp: boolean): void {
  if (!path.startsWith('/organization/')) return;
  const allowed = fromHttp ? HTTP_ORGANIZATION_PATHS : SERVER_ORGANIZATION_PATHS;
  if (!allowed.has(path)) throw new APIError('NOT_FOUND');
}

const BCRYPT_ROUNDS = 12;
const SESSION_DAYS = 7;

function checkSignUp(body: unknown): void {
  const { name, email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new APIError('BAD_REQUEST', { message: 'El nombre es requerido' });
  }
  try {
    validateEmail(typeof email === 'string' ? email : '');
  } catch (error) {
    if (error instanceof InvalidEmailError) throw new APIError('BAD_REQUEST', { message: error.message });
    throw error;
  }
  const strength = validatePassword(typeof password === 'string' ? password : '');
  if (!strength.valid) {
    throw new APIError('BAD_REQUEST', { message: strength.errors[0] });
  }
}

export function buildAuthOptions(input: AuthOptionsInput) {
  return {
    database: input.database,
    secret: input.secret,
    baseURL: input.baseURL,
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      password: {
        hash: (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS),
        verify: ({ hash, password }: { hash: string; password: string }) => bcrypt.compare(password, hash),
      },
    },
    session: {
      expiresIn: SESSION_DAYS * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
    },
    user: {
      additionalFields: {
        isActive: { type: 'boolean', required: false, defaultValue: true, input: false },
        isDeleted: { type: 'boolean', required: false, defaultValue: false, input: false },
        lastLoginAt: { type: 'date', required: false, input: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'memory',
      window: SIGN_IN_WINDOW_SECONDS,
      max: 100,
      customRules: {
        '/sign-in/email': { window: SIGN_IN_WINDOW_SECONDS, max: input.signInMaxAttempts },
        ...(input.signUpMaxAttempts === undefined
          ? {}
          : { '/sign-up/email': { window: SIGN_UP_WINDOW_SECONDS, max: input.signUpMaxAttempts } }),
      } as Record<string, { window: number; max: number }>,
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        checkOrganizationPath(ctx.path, Boolean(ctx.request));
        if (ctx.path === '/sign-up/email') checkSignUp(ctx.body);
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH || !input.onSignInFailed) return;
        const failure = failedSignIn(ctx.context.returned);
        const { email } = (ctx.body ?? {}) as Record<string, unknown>;
        if (!failure || typeof email !== 'string') return;
        const headers = ctx.request ?? ctx.headers;
        await input.onSignInFailed({
          email,
          failure,
          ipAddress: headers ? getIP(headers, ctx.context.options) : null,
          userAgent: ctx.headers?.get('user-agent') ?? null,
        });
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session: { userId: string }) => {
            const denial = await input.canSignIn(session.userId);
            if (denial) throw new APIError(denial.status, { code: SIGN_IN_DENIED_CODE, message: denial.message });
            const activeOrganizationId = await input.activeOrganizationFor(session.userId);
            return { data: { ...session, activeOrganizationId } };
          },
          after: async (session: AuthSessionInfo, ctx) => {
            await ctx?.context.internalAdapter.updateUser(session.userId, { lastLoginAt: new Date() });
            await input.onSessionCreated?.(session);
          },
        },
        delete: {
          after: async (session: AuthSessionInfo, ctx) => {
            if (ctx?.path === '/sign-out') await input.onSignOut?.(session);
          },
        },
      },
    },
    advanced: {
      useSecureCookies: input.secureCookies,
      ipAddress: { ipAddressHeaders: CLIENT_IP_HEADERS },
      database: { generateId: input.generateId },
    },
    plugins: [
      organization({
        ac: accessControl,
        roles: ORGANIZATION_ROLES,
        creatorRole: 'OWNER',
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        invitationExpiresIn: INVITATION_EXPIRES_IN_SECONDS,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: false,
        schema: {
          organization: {
            additionalFields: { email: { type: 'string', required: false, input: false } },
          },
          member: { modelName: 'membership' },
          invitation: {
            modelName: 'invitation',
            additionalFields: { storeId: { type: 'string', required: false } },
          },
        },
        organizationHooks: {
          beforeCreateInvitation: async ({ invitation }) => {
            if (invitation.role !== 'ADMIN') {
              throw new APIError('BAD_REQUEST', { message: 'Solo se puede invitar con el rol de administrador' });
            }
          },
          beforeAcceptInvitation: async ({ invitation, user }) => {
            const denial = await input.canAcceptInvitation({ userId: user.id, organizationId: invitation.organizationId });
            if (denial) throw new APIError(denial.status, { message: denial.message });
          },
          afterAcceptInvitation: async ({ invitation, member }) => {
            await input.onInvitationAccepted?.({
              memberId: member.id,
              invitationId: invitation.id,
              inviterId: invitation.inviterId,
            });
          },
        },
      }),
    ],
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions;
}
