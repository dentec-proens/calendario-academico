import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import { contentHash } from './calendars/lifecycle';
import { withoutRuleInName } from '../src/domain/calendar/activities/rule-names.ts';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

type StoredState = Doc<'calendarContents'>['state'];

/** The state with the dates renamed, or undefined when none still has an old name. */
export function withoutRuleInNames(state: StoredState): StoredState | undefined {
  const events = state.events.map(withoutRuleInName);
  return events.some((event, index) => event !== state.events[index])
    ? { ...state, events }
    : undefined;
}

/** One content: only its state changes; version and status stay. */
export async function renameContentDates(ctx: MutationCtx, row: Doc<'calendarContents'>) {
  const state = withoutRuleInNames(row.state);
  if (state) await ctx.db.patch('calendarContents', row._id, { state });
}

/**
 * One submission: state and fingerprint in one write. Its content changes the same way, so a
 * submission that matched its content still does, and a reviewed calendar can still be published.
 */
export async function renameSubmissionDates(ctx: MutationCtx, row: Doc<'calendarSubmissions'>) {
  const state = withoutRuleInNames(row.state);
  if (!state) return;
  if (contentHash(row) !== row.contentHash)
    throw new Error(`Troca dos nomes interrompida em ${row._id}: hash divergente.`);
  await ctx.db.patch('calendarSubmissions', row._id, {
    state,
    contentHash: contentHash({ ...row, state }),
  });
}

// Contents first: until the submissions follow, publishing a reviewed calendar is refused (409).
export const renameDatesInContents = migrations.define({
  table: 'calendarContents',
  batchSize: 1,
  migrateOne: renameContentDates,
});

export const renameDatesInSubmissions = migrations.define({
  table: 'calendarSubmissions',
  batchSize: 1,
  migrateOne: renameSubmissionDates,
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.renameDatesInContents,
  internal.migrations.renameDatesInSubmissions,
];

export const start = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await migrations.runSerially(ctx, pending);
    return null;
  },
});

export const status = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      name: v.string(),
      state: v.union(
        v.literal('inProgress'),
        v.literal('success'),
        v.literal('failed'),
        v.literal('canceled'),
        v.literal('unknown'),
      ),
      processed: v.number(),
      error: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    if (!pending.length) return [];
    const statuses = await migrations.getStatus(ctx, { migrations: pending });
    // In the order of `pending`, the order they run in.
    const order = pending.map((reference) => getFunctionName(reference));
    statuses.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    return statuses.map(({ name, state, processed, error }) => ({
      name,
      state,
      processed,
      error: error ?? null,
    }));
  },
});
