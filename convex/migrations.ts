import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { v } from 'convex/values';
import { cleanInstitutionalHolidayName } from '../src/domain/institution/catalogue.ts';
import { components, internal } from './_generated/api';
import { internalMutation, internalQuery } from './_generated/server';
import { bumpRevision } from './catalogue/model';
import schema from './schema';

export const migrations = new Migrations(components.migrations, { schema, internalMutation });

/** CLI entry for one migration, including `dryRun` (docs/implantacao-convex-vercel.md, Comandos). */
export const run = migrations.runner();

/**
 * Removes legacy classification suffixes from the seeded 2027 institutional holiday/recess names
 * when they still match the original seeded text verbatim, leaving manual admin renames intact.
 */
export const cleanInstitutionalHolidayNames = migrations.define({
  table: 'institutionalEvents',
  migrateOne: async (ctx, event) => {
    const next = cleanInstitutionalHolidayName(event.code, event.name);
    if (!next) return undefined;
    await bumpRevision(ctx, event.year);
    return { name: next };
  },
});

const pending: MigrationFunctionReference[] = [internal.migrations.cleanInstitutionalHolidayNames];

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
