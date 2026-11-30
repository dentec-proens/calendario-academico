import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import { contentHash } from './calendars/lifecycle';
import { withoutNoticeCycle } from '../src/domain/calendar/activities/notice-cycle.ts';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/**
 * The transfer notice became an activity once per calendar (consup-292-2027-v16): its dates lose
 * the cycle of their link, in every status, submissions included. Undefined when no date links to
 * it by cycle, so a rerun writes nothing. The contraction removes this migration with the reading
 * that tolerates the cycle (`withoutNoticeCycle`).
 */
export function withoutNoticeCycles(state: StoredState): StoredState | undefined {
  const events = state.events.map((event) =>
    event.activity ? { ...event, activity: withoutNoticeCycle(event.activity) } : event,
  );
  return events.some((event, index) => event.activity !== state.events[index]!.activity)
    ? { ...state, events }
    : undefined;
}
type StoredState = Doc<'calendarContents'>['state'];

/** One content: only its state changes; version and status stay. */
export async function dropContentNoticeCycles(ctx: MutationCtx, row: Doc<'calendarContents'>) {
  const state = withoutNoticeCycles(row.state);
  if (state) await ctx.db.patch('calendarContents', row._id, { state });
}

/**
 * One submission: state and fingerprint in one write. Its content changes the same way, so a
 * submission that matched its content still does.
 */
export async function dropSubmissionNoticeCycles(
  ctx: MutationCtx,
  row: Doc<'calendarSubmissions'>,
) {
  const state = withoutNoticeCycles(row.state);
  if (!state) return;
  if (contentHash(row) !== row.contentHash)
    throw new Error(`Retirada do ciclo do edital interrompida em ${row._id}: hash divergente.`);
  await ctx.db.patch('calendarSubmissions', row._id, {
    state,
    contentHash: contentHash({ ...row, state }),
  });
}

export const dropNoticeCyclesFromContents = migrations.define({
  table: 'calendarContents',
  batchSize: 1,
  migrateOne: dropContentNoticeCycles,
});

export const dropNoticeCyclesFromSubmissions = migrations.define({
  table: 'calendarSubmissions',
  batchSize: 1,
  migrateOne: dropSubmissionNoticeCycles,
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.dropNoticeCyclesFromContents,
  internal.migrations.dropNoticeCyclesFromSubmissions,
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
