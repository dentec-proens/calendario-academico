import { expect, test } from 'vitest';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import { createNativeFixture } from '../helpers/native-database.ts';
import {
  storedCases,
  storedCatalogueRows,
  type StoredCase,
  type StoredSubmission,
} from '../helpers/stored-fixtures.ts';

/**
 * A document of format 4 is refused by the storage validators, and clients built for an earlier
 * format are refused by `saveCalendar` and `saveReview`.
 */
async function calendar() {
  const fixture = await createNativeFixture();
  const campus = fixture.asClient('campus-a');
  const record = await campus.mutation(api.calendars.createCalendar, {
    body: {
      campusId: fixture.ids.campuses.a,
      year: 2027,
      label: 'Cursos integrados',
      offers: [{ kind: 'integrado', organization: 'anual' }],
    },
  });
  const contentId = await fixture.client.run(
    async (ctx) =>
      (await ctx.db
        .query('calendarContents')
        .withIndex('by_calendarId', (q) => q.eq('calendarId', record.id as Id<'calendars'>))
        .unique())!._id,
  );
  return { fixture, campus, record, contentId };
}

/**
 * The stored documents use synthetic names where the schema holds native IDs (users, the calendar).
 * Those references become rows of the test database. The fixtures predate the base frozen only on
 * publication: as the migration of release 1d2b5481 did, the contents lose the copy of the base and
 * the rules stamp, and every row loses the reference documents. Everything else is the stored value.
 */
function nativeReferences(calendarId: Id<'calendars'>, userId: Id<'users'>, item: StoredCase) {
  const submission = ({
    calendarId: _calendar,
    documentSnapshot: _documents,
    ...stored
  }: StoredSubmission) => ({
    ...stored,
    calendarId,
    submittedBy: { ...(stored.submittedBy as object), id: userId },
  });
  const { rulesetVersion: _stamp, ...state } = item.content.state as Record<string, unknown>;
  return { state, submissions: item.submissions.map(submission) };
}

test('the stored fixtures are accepted by the schema', async () => {
  const { fixture, record, contentId } = await calendar();
  const calendarId = record.id as Id<'calendars'>;
  const userId = fixture.ids.users.admin!;
  const submissions = await fixture.client.run(async (ctx) => {
    let count = 0;
    for (const item of storedCases()) {
      const native = nativeReferences(calendarId, userId, item);
      await ctx.db.patch(contentId, { state: native.state as never });
      for (const submission of native.submissions) {
        await ctx.db.insert('calendarSubmissions', submission as never);
        count += 1;
      }
    }
    for (const row of storedCatalogueRows())
      await ctx.db.insert('institutionalEvents', row as never);
    return count;
  });
  expect(submissions).toBe(storedCases().flatMap((item) => item.submissions).length);
  expect(submissions).toBeGreaterThan(0);
});
