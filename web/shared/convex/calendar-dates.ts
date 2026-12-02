import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../../convex/_generated/api.js';
import { readCalendarDates, readActivityDates } from '#src/domain/calendar/civil-dates.ts';

/**
 * The calendar as the editor reads it. `institutionalSnapshot` and `catalogueRevision` repeat the
 * effective base only for tabs opened before it was frozen only on publication; this client reads
 * `institutionalEvents` and `currentCatalogueRevision`.
 */
export function calendarRecordDates(record: FunctionReturnType<typeof api.calendars.calendar>) {
  const {
    institutionalSnapshot: _legacyEvents,
    catalogueRevision: _legacyRevision,
    ...rest
  } = record;
  return {
    ...rest,
    state: readCalendarDates(record.state),
    institutionalEvents: record.institutionalEvents.map(readActivityDates),
  };
}

export function calendarSaveDates(saved: FunctionReturnType<typeof api.calendars.saveCalendar>) {
  return {
    ...saved,
    state: readCalendarDates(saved.state),
  };
}

export function submissionDates(
  submission: FunctionReturnType<typeof api.calendars.submissionContent>,
) {
  return {
    ...submission,
    state: readCalendarDates(submission.state),
    institutionalSnapshot: submission.institutionalSnapshot.map(readActivityDates),
  };
}
