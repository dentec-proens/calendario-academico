import { expect, test } from 'vitest';
import {
  calendarMonths,
  dateDescription,
  dateLabel,
  dateOfRange,
  mainLink,
  monthHeading,
  monthShort,
  registeredDates,
  yearMarks,
  type ReviewDate,
} from '../../web/features/reviews/calendar-dates.ts';

const date = (changes: Partial<ReviewDate> = {}): ReviewDate => ({
  key: 'date',
  name: 'Conselho de classe',
  start: '2027-05-15',
  end: '2027-05-15',
  origin: 'campus',
  internal: false,
  offers: [],
  criteria: [],
  ...changes,
});

test('a limit says which of the two it is', () => {
  expect(dateLabel(date())).toBe('Conselho de classe');
  expect(dateLabel(date({ name: '1º semestre', edge: 'start' }))).toBe('Início — 1º semestre');
  expect(dateLabel(date({ name: '1º semestre', edge: 'end' }))).toBe('Término — 1º semestre');
  // A date drawn by its limits is still the whole range: only its marks on the grid say which.
  expect(dateLabel(date({ name: '1ª etapa', end: '2027-07-15', drawn: 'limits' }))).toBe(
    '1ª etapa',
  );
});

test('a date is drawn for the open criterion, otherwise for the one it serves best', () => {
  const criteria = [
    { id: 'XVII', as: 'hint' as const },
    { id: 'saturdays', as: 'evidence' as const },
    { id: 'XIII', as: 'evidence' as const },
  ];
  expect(mainLink(date({ criteria }), 'XVII')).toEqual({ id: 'XVII', as: 'hint' });
  // Without the open criterion among them, a registered date comes before a name found.
  expect(mainLink(date({ criteria }), 'annual')).toEqual({ id: 'saturdays', as: 'evidence' });
  expect(mainLink(date(), 'annual')).toBeUndefined();
});

test('a date reads whole in words: when, what, whose and for which criteria', () => {
  const titles: Record<string, string> = { XIII: 'Conselhos', XVII: 'Eventos do campus' };
  expect(
    dateDescription(
      date({
        end: '2027-05-17',
        offers: ['Técnico integrado'],
        criteria: [
          { id: 'XIII', as: 'evidence' },
          { id: 'XVII', as: 'hint' },
        ],
      }),
      (id) => titles[id]!,
    ),
  ).toBe(
    '15 a 17 de maio de 2027: Conselho de classe. Campus. Técnico integrado. Critérios: Conselhos; Eventos do campus (encontrada pelo nome)',
  );
  // The category it is painted with on the printed calendar is said by its name in the legend.
  expect(dateDescription(date({ category: 'conselho' }), () => '')).toBe(
    '15 de maio de 2027: Conselho de classe. Campus. Categoria: Conselhos de classe. Nenhum critério lê esta data',
  );
  expect(dateDescription(date({ origin: 'base', internal: true }), () => '')).toBe(
    '15 de maio de 2027: Conselho de classe. Data interna. Base institucional. Nenhum critério lê esta data',
  );
});

test('the line of a criterion tells only the dates registered for it', () => {
  const link = (id: string, as: 'evidence' | 'hint' | 'internal') => ({ criteria: [{ id, as }] });
  const dates = [link('XII', 'evidence'), link('XII', 'hint'), link('XIII', 'evidence')];
  expect(registeredDates(dates, 'XII')).toEqual([dates[0]]);
});

test('the months of the calendar reach the months of its dates in other years', () => {
  expect(calendarMonths(2027, [])).toHaveLength(12);
  const months = calendarMonths(2027, [{ start: '2026-12-14', end: '2026-12-18' }]);
  expect([months[0], months.at(-1), months.length]).toEqual(['2026-12', '2027-12', 13]);
  expect(monthShort('2026-12', 2027)).toBe('dez/26');
  expect(monthShort('2027-07', 2027)).toBe('jul');
});

test('a month is named over its weeks', () => {
  expect(monthHeading('2027-07')).toBe('Julho de 2027');
  expect(monthHeading('2026-12')).toBe('Dezembro de 2026');
});

test('the year bar marks each month a date reaches, the open criterion over what may serve it', () => {
  const dates = [
    { id: 'open', start: '2027-07-07', end: '2027-07-07' },
    { id: 'maybe', start: '2027-06-16', end: '2027-07-15' },
    { id: 'other', start: '2027-07-20', end: '2027-07-20' },
  ];
  const marks = yearMarks(['2027-06', '2027-07'], dates, (date) =>
    date.id === 'other' ? null : (date.id as 'open' | 'maybe'),
  );
  expect(marks.get('2027-06')).toEqual([{ kind: 'maybe', left: 50, width: 50 }]);
  const july = marks.get('2027-07')!;
  expect(july.map(({ kind }) => kind)).toEqual(['maybe', 'open']);
  expect(july[0]).toEqual({ kind: 'maybe', left: 0, width: (15 / 31) * 100 });
  // One day of 31 would hardly show: a mark keeps a width that does.
  expect(july[1]).toEqual({ kind: 'open', left: (6 / 31) * 100, width: 6 });
});

test('the year bar marks only the first and last days of a date drawn by its limits', () => {
  const window = { start: '2027-02-02', end: '2027-04-16', drawn: 'limits' as const };
  const marks = yearMarks(['2027-02', '2027-03', '2027-04'], [window], () => 'open');
  expect(marks.get('2027-02')).toEqual([{ kind: 'open', left: (1 / 28) * 100, width: 6 }]);
  // The month between has no mark, though the date goes through it.
  expect(marks.get('2027-03')).toEqual([]);
  expect(marks.get('2027-04')).toEqual([{ kind: 'open', left: (15 / 30) * 100, width: 6 }]);
});

test('a line of a criterion leads to the date with its range, and a period to where it starts', () => {
  const at = (key: string, start: string, end: string, name = key, internal = false) => ({
    key,
    start,
    end,
    name,
    internal,
  });
  const meeting = at('meeting', '2027-03-01', '2027-03-05');
  const sameStart = at('longer', '2027-03-01', '2027-03-20');
  const opens = at('opens', '2027-02-08', '2027-02-08');
  const closes = at('closes', '2027-07-09', '2027-07-09');
  const dates = [sameStart, meeting, opens, closes];
  expect(dateOfRange(dates, { start: '2027-03-01', end: '2027-03-05' })).toBe(meeting);
  expect(dateOfRange(dates, { start: '2027-02-08', end: '2027-07-09' })).toBe(opens);
  expect(dateOfRange(dates, { start: '2027-03-01', end: '2027-03-31' })).toBe(sameStart);
  expect(dateOfRange(dates, { start: '2027-05-01', end: '2027-05-02' })).toBeUndefined();
});

test('dates on the same days are told apart by the name and the kind the line knows', () => {
  const day = { start: '2027-10-05', end: '2027-10-05' };
  const rehearsal = { key: 'a', ...day, name: 'Ensaio da Semana Cultural', internal: true };
  const week = { key: 'b', ...day, name: 'Semana Cultural', internal: false };
  const twin = { key: 'c', ...day, name: 'Semana Cultural', internal: true };
  const dates = [rehearsal, twin, week];
  expect(dateOfRange(dates, { ...day, name: 'Semana Cultural', internal: false })).toBe(week);
  expect(dateOfRange(dates, { ...day, name: 'Semana Cultural', internal: true })).toBe(twin);
  expect(dateOfRange(dates, { ...day, name: 'Ensaio da Semana Cultural' })).toBe(rehearsal);
  // A date drawn by its limits is on the calendar without what its marks already say.
  const stage = {
    key: 'd',
    start: '2027-02-01',
    end: '2027-04-16',
    name: '1ª etapa',
    internal: false,
  };
  expect(
    dateOfRange([stage], {
      start: '2027-02-01',
      end: '2027-04-16',
      name: '1ª etapa — início e término',
    }),
  ).toBe(stage);
  // A name the calendar does not have falls back to the range alone.
  expect(dateOfRange(dates, { ...day, name: 'Outro nome' })).toBe(rehearsal);
});
