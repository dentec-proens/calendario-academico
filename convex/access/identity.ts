import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx, MutationCtx } from '../_generated/server';
import type { Member, PublicMember } from './contracts';
import { getAuthSessionId, getAuthUserId } from '@convex-dev/auth/server';
import { fail } from '../lib/shared';
import {
  institutionalEmailMessage,
  isInstitutionalEmail,
  normalizeEmail,
} from '../../src/domain/institution/institutional-email';
import { RECENT_AUTH_ERROR_CODE } from '../../src/shared/auth-errors';

export { RECENT_AUTH_ERROR_CODE };

export type Context = QueryCtx | MutationCtx;

export function institutionalEmail(value: unknown): string {
  if (typeof value !== 'string') fail(institutionalEmailMessage);
  const email = normalizeEmail(value);
  if (!isInstitutionalEmail(email)) fail(institutionalEmailMessage);
  return email;
}

export function storedMember(row: Doc<'users'>): Member {
  return {
    id: row._id,
    name: row.name!,
    email: row.email!,
    role: row.role,
    campusId: row.campusId ?? null,
    active: row.active,
    loginMethod: row.loginMethod,
    inviteExpiresAt: row.inviteExpiresAt,
    removedAt: row.removedAt,
    nativeInviteHash: row.nativeInviteHash,
    nativeResetHash: row.nativeResetHash,
    googleSubject: row.googleSubject,
    googleLastLoginAt: row.googleLastLoginAt,
  };
}

export function memberFromRow(row: Doc<'users'> | null): Member | null {
  if (
    !row ||
    typeof row.name !== 'string' ||
    typeof row.email !== 'string' ||
    !isInstitutionalEmail(row.email) ||
    !['ADMIN', 'CAMPUS', 'PARECERISTA'].includes(row.role) ||
    (row.role === 'CAMPUS' && !row.campusId) ||
    row.active !== true ||
    row.removedAt !== undefined
  )
    return null;
  return storedMember(row);
}

export function safeMember(user: Member): PublicMember {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    campusId: user.campusId ?? null,
    active: !!user.active,
    inviteExpiresAt: user.inviteExpiresAt ?? null,
    loginMethod: user.loginMethod || 'local',
  };
}

export async function assertUserSession(
  ctx: Context,
  id: Id<'users'>,
  sessionId: Id<'authSessions'>,
) {
  const [row, session] = await Promise.all([ctx.db.get(id), ctx.db.get(sessionId)]);
  const user = memberFromRow(row);
  if (
    !user ||
    !session ||
    session.userId !== id ||
    session.expirationTime <= Date.now() ||
    (session.generation ?? 0) !== (row!.sessionGeneration ?? 0)
  )
    fail('Entre com sua conta.', 401);
  return { row: row!, user, session };
}

export async function requireNativeUser(ctx: Context) {
  const id = await getAuthUserId(ctx);
  const sessionId = await getAuthSessionId(ctx);
  if (!id || !sessionId) fail('Entre com sua conta.', 401);
  return assertUserSession(ctx, id, sessionId);
}

export async function requireAdmin(ctx: Context) {
  const auth = await requireNativeUser(ctx);
  if (auth.user.role !== 'ADMIN') fail('Acesso exclusivo da administração.', 403);
  return auth;
}

export const RECENT_ADMIN_WINDOW_MS = 30 * 60_000;

export async function requireRecentAdmin(ctx: MutationCtx) {
  const auth = await requireAdmin(ctx);
  if (
    Date.now() - (auth.session.authenticatedAt ?? auth.session._creationTime) >
    RECENT_ADMIN_WINDOW_MS
  ) {
    fail(
      'Esta operação exige autenticação recente. Confirme sua senha ou entre novamente antes de continuar.',
      403,
      RECENT_AUTH_ERROR_CODE,
    );
  }
  return auth;
}
