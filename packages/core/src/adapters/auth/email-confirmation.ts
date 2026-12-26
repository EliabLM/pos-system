import { createHmac, randomUUID } from 'node:crypto';
import { APIError } from 'better-auth/api';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { auditSafely } from '../prisma/audit.js';
import { prisma, systemDb } from '../prisma/db.js';
import { clearEmailStop } from './email-stops.js';
import type { EmailStopReason, Prisma } from '../../generated/prisma/client.js';

export const EMAIL_CONFIRMATION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const EMAIL_CONFIRMATION_PATH = '/confirmar-correo';
export const EMAIL_ALREADY_CONFIRMED_MESSAGE = 'Tu correo ya está confirmado';
export const REQUESTED_NONCE_PREFIX = 'requested-';

const identifierOf = (userId: string) => `email-confirmation:${userId}`;

function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('Falta BETTER_AUTH_SECRET para firmar el enlace de confirmación');
  return secret;
}

export interface EmailConfirmationRequest {
  userId: string;
  email: string;
  nonce: string;
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

export function signEmailConfirmation({ userId, email, nonce }: EmailConfirmationRequest, issuedAt: Date): string {
  const iat = Math.floor(issuedAt.getTime() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256' }));
  const payload = base64url(
    JSON.stringify({ email: email.toLowerCase(), userId, nonce, iat, exp: iat + EMAIL_CONFIRMATION_TTL_SECONDS }),
  );
  const signature = createHmac('sha256', authSecret()).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export async function rememberEmailConfirmation(
  userId: string,
  nonce: string,
  issuedAt: Date,
  { reopen = false }: { reopen?: boolean } = {},
): Promise<void> {
  const identifier = identifierOf(userId);
  await systemDb.$transaction(async (tx) => {
    await tx.verification.deleteMany({ where: { identifier } });
    await tx.verification.create({
      data: {
        identifier,
        value: nonce,
        createdAt: issuedAt,
        expiresAt: new Date(issuedAt.getTime() + EMAIL_CONFIRMATION_TTL_SECONDS * 1000),
      },
    });
    if (reopen) await clearEmailStop(tx, userId);
  });
}

export async function forgetEmailConfirmation(
  tx: Pick<Prisma.TransactionClient, 'verification'>,
  userId: string,
): Promise<void> {
  await tx.verification.deleteMany({ where: { identifier: identifierOf(userId) } });
}

export async function issueEmailConfirmation(
  request: EmailConfirmationRequest,
  issuedAt: Date = new Date(),
): Promise<string> {
  const token = signEmailConfirmation(request, issuedAt);
  await rememberEmailConfirmation(request.userId, request.nonce, issuedAt);
  return token;
}

export function emailConfirmationLink(webUrl: string, token: string): string {
  const url = new URL(EMAIL_CONFIRMATION_PATH, webUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

interface ConfirmationClaims {
  email?: unknown;
  userId?: unknown;
  nonce?: unknown;
}

export function emailConfirmationClaims(token: string): ConfirmationClaims | null {
  const [, payload] = token.split('.');
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof claims === 'object' && claims !== null ? (claims as ConfirmationClaims) : null;
  } catch {
    return null;
  }
}

const invalidToken = () => new APIError('UNAUTHORIZED', { code: 'INVALID_TOKEN', message: 'El enlace ya no sirve' });

export async function assertLatestEmailConfirmation(token: unknown): Promise<void> {
  if (typeof token !== 'string') return;
  const claims = emailConfirmationClaims(token);
  if (!claims) return;
  if (typeof claims.userId !== 'string' || typeof claims.nonce !== 'string') throw invalidToken();
  const user = await systemDb.user.findUnique({ where: { id: claims.userId }, select: { emailVerified: true } });
  if (user?.emailVerified) return;
  const latest = await systemDb.verification.findFirst({
    where: { identifier: identifierOf(claims.userId) },
    orderBy: { createdAt: 'desc' },
    select: { value: true },
  });
  if (latest?.value !== claims.nonce) throw invalidToken();
}

export async function recordEmailConfirmed(
  userId: string,
  organizationOf: (userId: string) => Promise<string | null>,
  now: Date = new Date(),
): Promise<void> {
  await systemDb.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: now, emailStoppedAt: null, emailStopReason: null } });
    await tx.verification.deleteMany({ where: { identifier: identifierOf(userId) } });
  });
  const organizationId = await organizationOf(userId).catch(() => null);
  await auditSafely(systemDb, { userId, organizationId }, 'user.email_verified', { targetType: 'user', targetId: userId });
}

export interface EmailConfirmationStatus {
  email: string;
  verified: boolean;
  sent: boolean;
  stoppedBy: EmailStopReason | null;
}

export async function getEmailConfirmationStatus(actor: Actor): Promise<EmailConfirmationStatus> {
  assertOwner(actor);
  const [user, delivery, pending] = await Promise.all([
    systemDb.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { email: true, emailVerified: true, emailStopReason: true },
    }),
    prisma.noticeDelivery.findFirst({
      where: { organizationId: actor.organizationId, userId: actor.userId, kind: 'EMAIL_CONFIRMATION', status: 'SENT' },
      select: { id: true },
    }),
    systemDb.verification.findFirst({ where: { identifier: identifierOf(actor.userId) }, select: { id: true } }),
  ]);
  return {
    email: user.email,
    verified: user.emailVerified,
    sent: delivery !== null || pending !== null,
    stoppedBy: user.emailStopReason,
  };
}

export interface RequestedEmailConfirmation {
  email: string;
  token: string;
  nonce: string;
  issuedAt: Date;
  reopen: boolean;
}

export async function requestEmailConfirmation(actor: Actor, now: Date = new Date()): Promise<RequestedEmailConfirmation> {
  assertOwner(actor);
  const user = await systemDb.user.findUniqueOrThrow({
    where: { id: actor.userId },
    select: { email: true, emailVerified: true, emailStopReason: true },
  });
  const reopen = user.emailStopReason !== null;
  if (user.emailVerified && !reopen) throw new RuleError('CONFLICT', EMAIL_ALREADY_CONFIRMED_MESSAGE);
  const nonce = `${REQUESTED_NONCE_PREFIX}${randomUUID()}`;
  const token = signEmailConfirmation({ userId: actor.userId, email: user.email, nonce }, now);
  return { email: user.email, token, nonce, issuedAt: now, reopen };
}
