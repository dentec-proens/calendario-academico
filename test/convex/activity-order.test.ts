import { expect, test } from 'vitest';
import { calendarRecordDates, calendarSaveDates } from '../../web/shared/convex/calendar-dates.ts';
import { civilDate } from '../../src/domain/civil-date.ts';
import { api } from '../../convex/_generated/api.js';
import type { Id } from '../../convex/_generated/dataModel.js';
import { createNativeFixture } from '../helpers/native-database.ts';
import { act, actAsIs, calendarStatus, readyContent } from '../helpers/lifecycle.ts';

test('draft save stays allowed when diary ends before final, while submission is blocked', async () => {
  const native = await createNativeFixture();
  const campus = native.asClient('campus-a');
  const created = await campus
    .mutation(api.calendars.createCalendar, {
      body: {
        campusId: native.ids.campuses.a,
        year: 2027,
        label: 'Proposta ordem diários',
        offers: [{ kind: 'integrado', organization: 'anual' }],
      },
    })
    .then(calendarRecordDates);
  const id = created.id as Id<'calendars'>;

  await native.client.run(async (ctx) => {
    await ctx.db.patch(id, { courses: 'Curso sintético' });
  });

  const content = readyContent();
  const finalEvent = content.events.find((event) => event.id === 'final-0')!;
  const diaryEvent = content.events.find((event) => event.id === 'diary-0')!;
  finalEvent.start = civilDate('2027-12-10');
  finalEvent.end = civilDate('2027-12-15');
  diaryEvent.start = civilDate('2027-12-08');
  diaryEvent.end = civilDate('2027-12-12');

  const state = { ...created.state, ...content };
  const saved = await campus
    .mutation(api.calendars.saveCalendar, {
      id,
      body: {
        version: created.version,
        state: JSON.parse(JSON.stringify(state)),
      },
    })
    .then(calendarSaveDates);
  expect(saved.version).toBeGreaterThan(created.version);

  await expect(actAsIs(campus, id, 'submit')).rejects.toThrow(/15 de dezembro de 2027/);
  expect((await calendarStatus(campus, id)).status).toBe('rascunho');

  // Moving diary to finish on or after final unblocks submission.
  diaryEvent.end = civilDate('2027-12-15');
  await campus
    .mutation(api.calendars.saveCalendar, {
      id,
      body: {
        version: saved.version,
        state: JSON.parse(JSON.stringify(state)),
      },
    })
    .then(calendarSaveDates);
  await act(campus, id, 'submit');
  expect((await calendarStatus(campus, id)).status).toBe('enviado');
});
