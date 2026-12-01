import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server';
import { calendarYears } from '../src/domain/policies/registry.ts';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/** What the inventory saw of a draft: any edit, rename, deletion or restore changes one of these. */
export type InventoriedDraft = Pick<
  Doc<'calendars'>,
  'status' | 'statusRevision' | 'version' | 'updatedAt' | 'deletedAt'
>;

/**
 * The three drafts of 2027 that still hold links of the operational checklist of years without a
 * norm, as the production export of 01/12/2026 had them (docs/plans/somente-anos-com-norma.md).
 * The administration chose to delete them: none will be used, and keeping them would keep those
 * links declared.
 */
const operationalDrafts: ReadonlyMap<string, InventoriedDraft> = new Map([
  [
    'jd7e7wkf8ne8r578yq0pggt87h8h157d',
    { status: 'rascunho', statusRevision: 0, version: 186, updatedAt: 1793880525151 },
  ],
  [
    'jd7d4btmynp6qb8khd5045fr658gtdbs',
    {
      status: 'rascunho',
      statusRevision: 0,
      version: 156,
      updatedAt: 1793360359645,
      deletedAt: 1794012396342,
    },
  ],
  [
    'jd70qxdfjbn19xc2pkqpf0h6h18gtbvz',
    { status: 'rascunho', statusRevision: 0, version: 112, updatedAt: 1793837357756 },
  ],
]);

/**
 * Deletes one listed draft and its content for good, trash included. It stops when the draft is
 * not exactly as inventoried, or has a submission or a review: only a person may decide about work
 * done since. The audit stays: it records who did what, holds no link, and reads a missing calendar.
 */
export async function purgeDraft(
  ctx: MutationCtx,
  row: Doc<'calendars'>,
  listed: ReadonlyMap<string, InventoriedDraft> = operationalDrafts,
) {
  const seen = listed.get(row._id);
  if (!seen) return;
  const submitted = await ctx.db
    .query('calendarSubmissions')
    .withIndex('by_calendarId_and_sequence', (q) => q.eq('calendarId', row._id))
    .first();
  const reviewed = await ctx.db
    .query('reviews')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', row._id))
    .first();
  const unchanged = (Object.keys(seen) as (keyof InventoriedDraft)[]).every(
    (key) => row[key] === seen[key],
  );
  if (!unchanged || row.deletedAt !== seen.deletedAt || submitted || reviewed)
    throw new Error(`Exclusão do rascunho ${row._id} interrompida: ele mudou desde o inventário.`);
  for await (const content of ctx.db
    .query('calendarContents')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', row._id)))
    await ctx.db.delete('calendarContents', content._id);
  await ctx.db.delete('calendars', row._id);
}

/**
 * A revision counter of a year without a norm serves no calendar. A year that still has base events
 * keeps it, so its revision never restarts under them.
 */
export async function dropRevisionWithoutNorm(ctx: MutationCtx, row: Doc<'catalogueRevisions'>) {
  if (calendarYears.includes(row.year)) return;
  const event = await ctx.db
    .query('institutionalEvents')
    .withIndex('by_year', (q) => q.eq('year', row.year))
    .first();
  if (!event) await ctx.db.delete('catalogueRevisions', row._id);
}

export const purgeOperationalDrafts = migrations.define({
  table: 'calendars',
  batchSize: 10,
  migrateOne: (ctx, row) => purgeDraft(ctx, row),
});

export const dropRevisionsWithoutNorm = migrations.define({
  table: 'catalogueRevisions',
  migrateOne: dropRevisionWithoutNorm,
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.purgeOperationalDrafts,
  internal.migrations.dropRevisionsWithoutNorm,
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
