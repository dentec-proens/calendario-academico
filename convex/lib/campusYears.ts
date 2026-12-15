import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Member } from '../access/contracts';
import type { Context } from './shared';
import { fail } from './shared';

export async function getCampusYear(ctx: Context, campusId: Id<'campuses'>, year: number) {
  return ctx.db
    .query('campusYears')
    .withIndex('by_campusId_and_year', (q) => q.eq('campusId', campusId).eq('year', year))
    .unique();
}

export async function campusYearsByYear(ctx: QueryCtx, year: number) {
  const rows = await ctx.db
    .query('campusYears')
    .withIndex('by_year', (q) => q.eq('year', year))
    .take(501);
  if (rows.length > 500) fail('Limite de registros anuais de campi excedido.');
  const map = new Map<Id<'campuses'>, Doc<'campusYears'>>();
  for (const row of rows) map.set(row.campusId, row);
  return map;
}

/**
 * Finds a legacy `calendars.seiProcess` for `(campusId, year)` when no `campusYears` row exists
 * yet, prioritizing a published (`vigente`) calendar and then the most recently updated one.
 */
async function legacyCampusYearSei(
  ctx: Context,
  campusId: Id<'campuses'>,
  year: number,
): Promise<string | undefined> {
  const rows = await ctx.db
    .query('calendars')
    .withIndex('by_campusId_and_year_and_status', (q) =>
      q.eq('campusId', campusId).eq('year', year),
    )
    .take(200);
  const candidates = rows.filter(
    (row) => row.deletedAt === undefined && row.status !== 'arquivado' && Boolean(row.seiProcess),
  );
  if (!candidates.length) return undefined;
  const published = candidates.find((row) => row.status === 'vigente');
  if (published?.seiProcess) return published.seiProcess;
  candidates.sort((a, b) => b.updatedAt - a.updatedAt);
  return candidates[0]?.seiProcess;
}

/**
 * Resolves the single SEI process of `(campusId, year)` from `campusYears`. When a `campusYears`
 * row exists, its `seiProcess` (including `undefined` when explicitly cleared) is authoritative.
 * Only when no `campusYears` row exists yet (pre-migration) does it fall back to `legacyFallback`
 * or any active legacy calendar row for the same `(campusId, year)`.
 */
export async function resolveCampusYearSei(
  ctx: Context,
  campusId: Id<'campuses'>,
  year: number,
  legacyFallback?: string,
): Promise<string | undefined> {
  const row = await getCampusYear(ctx, campusId, year);
  if (row) return row.seiProcess;
  if (legacyFallback) return legacyFallback;
  return legacyCampusYearSei(ctx, campusId, year);
}

/** Whether any live calendar for `(campusId, year)` is currently published (`vigente`). */
export async function hasPublishedCalendar(ctx: Context, campusId: Id<'campuses'>, year: number) {
  const rows = await ctx.db
    .query('calendars')
    .withIndex('by_campusId_and_year_and_status', (q) =>
      q.eq('campusId', campusId).eq('year', year).eq('status', 'vigente'),
    )
    .take(50);
  return rows.some((row) => row.deletedAt === undefined);
}

/**
 * Sets or clears the single SEI process for `(campusId, year)`, preserving any manual-flow fields
 * on the same row. Never deletes the `campusYears` row so an explicit clear stays authoritative
 * over any legacy `calendars.seiProcess` value.
 */
export async function writeCampusYearSei(
  ctx: MutationCtx,
  {
    campusId,
    year,
    seiProcess,
    user,
  }: {
    campusId: Id<'campuses'>;
    year: number;
    seiProcess: string | undefined;
    user: Member;
  },
) {
  const existing = await getCampusYear(ctx, campusId, year);
  const now = Date.now();
  const actor = { id: user.id, name: user.name };
  if (existing) {
    if (existing.seiProcess === seiProcess) return;
    const { _id, _creationTime, seiProcess: _prevSei, ...rest } = existing;
    await ctx.db.replace(existing._id, {
      ...rest,
      ...(seiProcess ? { seiProcess } : {}),
      seiUpdatedAt: now,
      seiUpdatedBy: actor,
    });
    return;
  }
  await ctx.db.insert('campusYears', {
    campusId,
    year,
    ...(seiProcess ? { seiProcess } : {}),
    manualFlow: false,
    seiUpdatedAt: now,
    seiUpdatedBy: actor,
  });
}
