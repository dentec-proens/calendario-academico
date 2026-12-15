import { readCalendarDates } from '../../src/domain/calendar/civil-dates.ts';
import { calendarName } from '../../src/domain/calendar/label';
import type { Doc, Id } from '../_generated/dataModel';
import type { Member } from '../access/contracts';
import { assertCampus } from '../lib/authorization';
import { resolveCampusYearSei } from '../lib/campusYears';
import type { Context } from '../lib/shared';
import { fail, iso } from '../lib/shared';
import type { DomainState, ContentState } from '../validators';
import { calendarAuthorship } from './authorship';

/** A calendar of the person's own work: every change and every private record goes through it. */
export async function calendarRow(ctx: Context, user: Member, id: Id<'calendars'>, trash = false) {
  const row = await ctx.db.get(id);
  if (!row || (!trash && row.deletedAt)) fail('Registro não encontrado.', 404);
  assertCampus(user, row.campusId);
  return row;
}

/** Any live calendar, for reading: a campus follows how the others build theirs. */
export async function readableCalendarRow(ctx: Context, id: Id<'calendars'>) {
  const row = await ctx.db.get(id);
  if (!row || row.deletedAt) fail('Registro não encontrado.', 404);
  return row;
}

export async function contents(ctx: Context, id: Id<'calendars'>) {
  const row = await ctx.db
    .query('calendarContents')
    .withIndex('by_calendarId', (q) => q.eq('calendarId', id))
    .unique();
  if (!row) fail('Conteúdo do calendário não encontrado.', 404);
  return row;
}

/** `own`: the person works on this campus; another campus does not see who wrote the calendar. */
export async function summary(
  ctx: Context,
  row: Doc<'calendars'>,
  campus: Doc<'campuses'>,
  own: boolean,
) {
  const successor = row.supersededBy ? await ctx.db.get(row.supersededBy) : null;
  const seiProcess = await resolveCampusYearSei(ctx, row.campusId, row.year, row.seiProcess);
  return {
    id: row._id,
    name: calendarName(row.year, campus.name, row.label),
    campusId: row.campusId,
    campusName: campus.name,
    year: row.year,
    offerKinds: row.offerKinds,
    status: row.status,
    statusRevision: row.statusRevision,
    ...(row.label ? { label: row.label } : {}),
    ...(row.derivedFrom ? { derivedFrom: row.derivedFrom } : {}),
    ...(seiProcess ? { seiProcess } : {}),
    ...(row.publishedAt ? { publishedAt: iso(row.publishedAt) } : {}),
    ...(row.archivedAt ? { archivedAt: iso(row.archivedAt) } : {}),
    ...(successor
      ? { supersededByName: calendarName(successor.year, campus.name, successor.label) }
      : {}),
    courses: row.courses,
    classes: row.classes,
    shifts: row.shifts,
    version: row.version,
    updatedAt: iso(row.updatedAt),
    ...(own ? await calendarAuthorship(ctx, row) : {}),
    ...(row.deletedAt ? { deletedAt: iso(row.deletedAt) } : {}),
  };
}

export function domainState(
  row: Doc<'calendars'>,
  campus: Doc<'campuses'>,
  state: ContentState,
): DomainState {
  return {
    ...readCalendarDates(state),
    year: row.year,
    campus: campus.name,
  };
}

export async function campusName(ctx: Context, row: Pick<Doc<'calendars'>, 'campusId'>) {
  const campus = await ctx.db.get(row.campusId);
  if (!campus) fail('Campus não encontrado.', 404);
  return campus.name;
}
