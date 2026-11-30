import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import { contentHash } from './calendars/lifecycle';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/**
 * The transfer notice became a date like any other: its publication status, admission purpose and
 * destinations leave every stored date, of every status, submissions included. The cycle the
 * notice precedes comes from its link, and the publication status had no equivalent. Undefined
 * when no date carries notice data, so a rerun writes nothing. The contraction removes this
 * migration with `storedContentState`.
 */
export function withoutNotices(state: StoredState): StoredState | undefined {
  if (!state.events.some((event) => event.notice !== undefined)) return undefined;
  return { ...state, events: state.events.map(({ notice: _notice, ...event }) => event) };
}
type StoredState = Doc<'calendarContents'>['state'];

/** One content: only its state changes; version and status stay. */
export async function dropContentNotices(ctx: MutationCtx, row: Doc<'calendarContents'>) {
  const state = withoutNotices(row.state);
  if (state) await ctx.db.patch('calendarContents', row._id, { state });
}

/**
 * One submission: state and fingerprint in one write. Its content and the calendar's change the
 * same way, so a submission that matched its content still does.
 */
export async function dropSubmissionNotices(ctx: MutationCtx, row: Doc<'calendarSubmissions'>) {
  const state = withoutNotices(row.state);
  if (!state) return;
  if (contentHash(row) !== row.contentHash)
    throw new Error(`Remoção dos dados de edital interrompida em ${row._id}: hash divergente.`);
  await ctx.db.patch('calendarSubmissions', row._id, {
    state,
    contentHash: contentHash({ ...row, state }),
  });
}

export const dropNoticesFromContents = migrations.define({
  table: 'calendarContents',
  batchSize: 1,
  migrateOne: dropContentNotices,
});

export const dropNoticesFromSubmissions = migrations.define({
  table: 'calendarSubmissions',
  batchSize: 1,
  migrateOne: dropSubmissionNotices,
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.dropNoticesFromContents,
  internal.migrations.dropNoticesFromSubmissions,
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
