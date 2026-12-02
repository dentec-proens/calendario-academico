import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { isPublished } from '../src/domain/calendar/lifecycle';
import { rulesetVersion } from '../src/domain/policies/registry';
import { components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalMutation, internalQuery } from './_generated/server';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/**
 * The patch that removes the SEI process a parecer kept, or `undefined` when it has none. The
 * process lives in `calendars.seiProcess`; the inventory of the production data before the change
 * found every filled value repeating the calendar's, so nothing is lost.
 */
export function withoutReviewProcess(row: { processNumber?: string }) {
  return row.processNumber === undefined ? undefined : { processNumber: undefined };
}

export const clearReviewProcess = migrations.define({
  table: 'reviews',
  migrateOne: (_ctx, row) => withoutReviewProcess(row),
});

/** After `clearReviewProcess`, so no save copies the field back into an archived revision. */
export const clearReviewVersionProcess = migrations.define({
  table: 'reviewVersions',
  migrateOne: (_ctx, row) => withoutReviewProcess(row),
});

type StoredContent = Pick<
  Doc<'calendarContents'>,
  | 'calendarId'
  | 'state'
  | 'publication'
  | 'catalogueRevision'
  | 'institutionalSnapshot'
  | 'documentSnapshot'
>;

/**
 * The patch that leaves a content with only what the campus wrote, plus the base its publication
 * froze, or `undefined` when there is nothing to change. A published content gains `publication`
 * from the copy it kept, with the rules it was stamped with, or, lacking a stamp, those its year
 * and offers resolve to now; an existing `publication` is never rewritten. Every content loses the
 * copy and the stamp: until publication a calendar follows the base and the rules in force. A
 * published content without a copy has nothing to freeze, and stops the migration.
 */
export function contentWithPublication(
  content: StoredContent,
  calendar: Pick<Doc<'calendars'>, 'status' | 'year'> | null,
) {
  const { rulesetVersion: stamp, ...state } = content.state;
  const patch: Partial<Doc<'calendarContents'>> = {};
  if (calendar && isPublished(calendar.status) && !content.publication) {
    if (content.institutionalSnapshot === undefined || content.catalogueRevision === undefined)
      throw new Error(`O calendário publicado ${content.calendarId} não guarda a cópia da base.`);
    patch.publication = {
      events: content.institutionalSnapshot,
      catalogueRevision: content.catalogueRevision,
      rulesetVersion: stamp ?? rulesetVersion({ year: calendar.year, offers: state.offers }),
    };
  }
  // A patch is shallow: the whole state is written without the stamp.
  if (stamp !== undefined) patch.state = state;
  if (content.institutionalSnapshot !== undefined) patch.institutionalSnapshot = undefined;
  if (content.catalogueRevision !== undefined) patch.catalogueRevision = undefined;
  if (content.documentSnapshot !== undefined) patch.documentSnapshot = undefined;
  return Object.keys(patch).length ? patch : undefined;
}

/** Reads the calendar's status in the same transaction; its version and `updatedAt` stay. */
export const migrateContentPublication = migrations.define({
  table: 'calendarContents',
  // A content holds a whole calendar; small batches keep each transaction far from its limits.
  batchSize: 10,
  migrateOne: async (ctx, content) =>
    contentWithPublication(content, await ctx.db.get(content.calendarId)),
});

/**
 * The patch that removes the reference documents a submission or a parecer copied, or `undefined`
 * when there are none. No screen shows them, and the backup keeps what there was: a declared
 * revocation of the evidence (docs/migracao-schema.md).
 */
export function withoutDocuments(row: { documentSnapshot?: unknown }) {
  return row.documentSnapshot === undefined ? undefined : { documentSnapshot: undefined };
}

/** The rest of the submission's copy, the base and the rules it was made under, stays. */
export const clearSubmissionDocuments = migrations.define({
  table: 'calendarSubmissions',
  // A submission keeps a whole calendar, up to `maximumSubmissionBytes`.
  batchSize: 10,
  migrateOne: (_ctx, row) => withoutDocuments(row),
});

export const clearReviewDocuments = migrations.define({
  table: 'reviews',
  migrateOne: (_ctx, row) => withoutDocuments(row),
});

/** After `clearReviewDocuments`, in the order a save archives a parecer. */
export const clearReviewVersionDocuments = migrations.define({
  table: 'reviewVersions',
  migrateOne: (_ctx, row) => withoutDocuments(row),
});

const pending: MigrationFunctionReference[] = [
  internal.migrations.clearReviewProcess,
  internal.migrations.clearReviewVersionProcess,
  internal.migrations.migrateContentPublication,
  internal.migrations.clearSubmissionDocuments,
  internal.migrations.clearReviewDocuments,
  internal.migrations.clearReviewVersionDocuments,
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
