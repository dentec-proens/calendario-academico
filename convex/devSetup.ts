import { fail } from './lib/shared';
import { v } from 'convex/values';
import type { Infer } from 'convex/values';
import { environments } from '../config/environments';
import { campusNames, initialCatalogue } from '../src/domain/institution/catalogue.ts';
import { defaultCalendarYear } from '../src/domain/policies/registry.ts';
import { internalMutation } from './_generated/server';
import { isSupportedPasswordSecret } from './authCrypto';
import { setPassword } from './access/store';
import type { MutationCtx } from './_generated/server';
import type { TableNames } from './_generated/dataModel';
import schema from './schema';
import type { modality } from './validators';

function assertE2EDevelopment(expectedCloudUrl: string) {
  if (
    expectedCloudUrl === environments.production.url ||
    process.env.CONVEX_CLOUD_URL !== expectedCloudUrl ||
    !/^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.convex\.cloud$/.test(expectedCloudUrl)
  )
    fail('A preparação E2E exige o desenvolvimento explicitamente conferido, nunca produção.');
}

async function e2eCampus(ctx: MutationCtx, runId: string) {
  if (!/^[a-f0-9]{12}$/.test(runId)) fail('Identificador E2E inválido.');
  const name = `Testes E2E ${runId}`;
  const prior = await ctx.db
    .query('campuses')
    .withIndex('by_name', (q) => q.eq('name', name))
    .unique();
  if (prior?.archived) fail('A unidade E2E está arquivada. Prepare outra execução.');
  return prior?._id ?? ctx.db.insert('campuses', { name, archived: false });
}

export const prepareE2E = internalMutation({
  args: {
    expectedCloudUrl: v.string(),
    runId: v.string(),
    secret: v.string(),
  },
  returns: v.object({ campusId: v.id('campuses'), userId: v.id('users'), year: v.number() }),
  handler: async (ctx, { expectedCloudUrl, runId, secret }) => {
    assertE2EDevelopment(expectedCloudUrl);
    if (!isSupportedPasswordSecret(secret)) fail('Credencial de teste inválida.');
    const campusId = await e2eCampus(ctx, runId);
    const email = `e2e-${runId}@ifpr.edu.br`;
    const name = `Testes E2E ${runId}`;
    const existing = await ctx.db
      .query('users')
      .withIndex('email', (q) => q.eq('email', email))
      .unique();
    if (
      existing &&
      (existing.name !== name ||
        existing.role !== 'ADMIN' ||
        existing.loginMethod !== 'local' ||
        !existing.active ||
        existing.removedAt !== undefined)
    )
      fail('A conta encontrada não pertence à preparação E2E.');
    // The run's own campus keeps its calendars apart; they are of the year with a norm.
    const year = defaultCalendarYear;
    const userId =
      existing?._id ??
      (await ctx.db.insert('users', {
        name,
        email,
        role: 'ADMIN',
        loginMethod: 'local',
        active: true,
      }));
    await setPassword(ctx, (await ctx.db.get(userId))!, secret);
    return { campusId, userId, year };
  },
});

export const initialize = internalMutation({
  args: { expectedCloudUrl: v.string() },
  returns: v.object({ initialized: v.boolean(), setupRequired: v.boolean() }),
  handler: async (ctx, { expectedCloudUrl }) => {
    const actualUrl = process.env.CONVEX_CLOUD_URL;
    if (
      expectedCloudUrl === environments.production.url ||
      actualUrl === environments.production.url ||
      !/^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.convex\.cloud$/.test(expectedCloudUrl) ||
      expectedCloudUrl !== actualUrl
    )
      fail('A inicialização exige o mesmo deployment dev validado pelo dev:setup.');

    const setupRequired = !(await ctx.db.query('users').first());
    // Derive the guard from the schema so a newly added table cannot silently
    // turn a partially populated deployment into an "empty" installation.
    for (const table of Object.keys(schema.tables) as TableNames[]) {
      if (await ctx.db.query(table).first()) return { initialized: false, setupRequired };
    }
    if (await ctx.db.system.query('_storage').first()) return { initialized: false, setupRequired };

    for (const name of campusNames) {
      await ctx.db.insert('campuses', { name, archived: false });
    }
    const catalogue = initialCatalogue();
    await ctx.db.insert('institutionSettings', { key: 'catalogue', revision: catalogue.revision });
    await ctx.db.insert('catalogueRevisions', { year: 2027, revision: catalogue.revision });
    for (const item of catalogue.events) {
      const { id: code, ...fields } = item;
      await ctx.db.insert('institutionalEvents', {
        ...fields,
        evidence: item.evidence ?? '',
        code,
        year: Number(item.start.slice(0, 4)),
        effect: item.effect,
        modalities: item.modalities as Infer<typeof modality>[],
      });
    }
    return { initialized: true, setupRequired: true };
  },
});
