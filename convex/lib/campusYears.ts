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

/** Resolves the single SEI process of `(campusId, year)` from `campusYears`. */
export async function resolveCampusYearSei(
  ctx: Context,
  campusId: Id<'campuses'>,
  year: number,
): Promise<string | undefined> {
  const row = await getCampusYear(ctx, campusId, year);
  return row?.seiProcess;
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

/** Sets or clears the single SEI process for `(campusId, year)`, preserving manual-flow fields. */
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
  if (!seiProcess) return;
  await ctx.db.insert('campusYears', {
    campusId,
    year,
    seiProcess,
    manualFlow: false,
    seiUpdatedAt: now,
    seiUpdatedBy: actor,
  });
}
