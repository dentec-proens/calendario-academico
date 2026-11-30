import { fail } from '../lib/shared';
import { v } from 'convex/values';
import { internal } from '../_generated/api';
import { action, mutation, internalMutation } from '../_generated/server';
import type { MutationCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { requireAdmin, requireRecentAdmin } from './identity';
import { appendAudit } from './store';
import { assertWritesOpen } from '../lib/maintenance';
import { validatePassword } from '../authCrypto';

type ReauthResult = { authenticatedAt: number } | { error: string };

export const verifyAndRefreshSession = internalMutation({
  args: { password: v.string() },
  returns: v.union(v.object({ authenticatedAt: v.number() }), v.object({ error: v.string() })),
  handler: async (ctx, { password }): Promise<ReauthResult> => {
    await assertWritesOpen(ctx);
    const { user, session } = await requireAdmin(ctx);
    if (user.loginMethod === 'google') return { error: 'InvalidAccountId' };
    validatePassword(password);
    const verified = await ctx.runMutation(internal.auth.store, {
      args: {
        type: 'retrieveAccountWithCredentials',
        provider: 'password',
        account: { id: user.email, secret: password },
      },
    });
    if (typeof verified === 'string') return { error: verified };
    if (!verified || !('user' in verified) || !verified.user)
      throw Error('Resposta de autenticação inválida.');
    if (verified.user._id !== user.id) throw Error('Conta inconsistente na reautenticação.');
    const authenticatedAt = Date.now();
    await ctx.db.patch(session._id, { authenticatedAt });
    return { authenticatedAt };
  },
});

export const reauthenticate = action({
  args: { password: v.string() },
  returns: v.object({ authenticatedAt: v.number() }),
  handler: async (ctx, { password }): Promise<{ authenticatedAt: number }> => {
    const result: ReauthResult = await ctx.runMutation(
      internal.access.security.verifyAndRefreshSession,
      { password },
    );
    if ('error' in result) {
      switch (result.error) {
        case 'InvalidSecret':
          fail('Senha incorreta.', 401);
        case 'TooManyFailedAttempts':
          fail('Muitas tentativas. Aguarde antes de tentar novamente.', 429);
        case 'InvalidAccountId':
          fail('Esta conta não possui senha local. Saia e entre novamente para continuar.', 403);
        default:
          throw Error('Resposta de autenticação inválida.');
      }
    }
    return result;
  },
});

async function unlock(ctx: MutationCtx, id: Id<'users'>, adminOnly = false) {
  const target = await ctx.db.get(id);
  if (
    !target ||
    !target.active ||
    target.removedAt !== undefined ||
    target.loginMethod !== 'local' ||
    (adminOnly && target.role !== 'ADMIN')
  )
    fail('Selecione uma conta ativa com senha local.');
  const account = await ctx.db
    .query('authAccounts')
    .withIndex('userIdAndProvider', (q) => q.eq('userId', id).eq('provider', 'password'))
    .unique();
  if (!account) fail('A conta ainda não possui senha local.');
  const limit = await ctx.db
    .query('authRateLimits')
    .withIndex('identifier', (q) => q.eq('identifier', account._id))
    .unique();
  if (limit) await ctx.db.delete(limit._id);
}

export const unlockPassword = mutation({
  args: { id: v.id('users') },
  returns: v.object({ ok: v.literal(true) }),
  handler: async (ctx, { id }) => {
    await assertWritesOpen(ctx);
    const { user } = await requireRecentAdmin(ctx);
    await unlock(ctx, id);
    await appendAudit(ctx, user.id, 'UNLOCK_PASSWORD_LOGIN', id);
    return { ok: true as const };
  },
});

// Only the deployment operator can call an internal function. This narrowly
// scoped contingency restores an ADMIN's normal login; it never issues tokens.
export const unlockAdminOperationally = internalMutation({
  args: { id: v.id('users'), incidentRef: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, incidentRef }) => {
    await assertWritesOpen(ctx);
    if (!/^[A-Za-z0-9._/-]{3,120}$/.test(incidentRef)) fail('Informe a referência do incidente.');
    await unlock(ctx, id, true);
    await ctx.db.insert('audit', {
      at: Date.now(),
      actorLabel: 'Contingência: operador da plataforma',
      action: 'UNLOCK_PASSWORD_LOGIN',
      target: { type: 'user', id },
      details: incidentRef,
    });
    return null;
  },
});
