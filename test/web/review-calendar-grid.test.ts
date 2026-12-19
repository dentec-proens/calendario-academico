import { expect, test } from 'vitest';
import {
  addMonths,
  calendarWeeks,
  monthEnd,
  monthsBetween,
  weekRows,
  weeksBetween,
  weekStart,
} from '../../web/features/reviews/calendar-grid.ts';

const date = (id: string, start: string, end = start) => ({ id, start, end });

test('weeks run from Sunday to Saturday, whatever day they are asked from', () => {
  // 1 July 2027 is a Thursday.
  expect(weekStart('2027-07-01')).toBe('2027-06-27');
  expect(weekStart('2027-06-27')).toBe('2027-06-27');
  const [week] = weekRows('2027-07-01', 1, []);
  expect(week!.days).toEqual([
    '2027-06-27',
    '2027-06-28',
    '2027-06-29',
    '2027-06-30',
    '2027-07-01',
    '2027-07-02',
    '2027-07-03',
  ]);
  // Both ends count: from a Thursday to the Sunday ten days later, three weeks.
  expect(weeksBetween('2027-07-01', '2027-07-11')).toBe(3);
  expect(weeksBetween('2027-07-01', '2027-07-03')).toBe(1);
});

test('a date that crosses weeks becomes one segment in each, marked as continued', () => {
  const rows = weekRows('2027-07-04', 3, [date('vacation', '2027-07-08', '2027-07-20')]);
  expect(rows.map(({ segments }) => segments.map(({ item: _item, ...rest }) => rest))).toEqual([
    [{ column: 5, span: 3, lane: 0, room: 0, continued: { before: false, after: true } }],
    [{ column: 1, span: 7, lane: 0, room: 0, continued: { before: true, after: true } }],
    [{ column: 1, span: 3, lane: 0, room: 4, continued: { before: true, after: false } }],
  ]);
});

test('dates that overlap take different lanes, and a later one reuses a lane left free', () => {
  const [week] = weekRows('2027-07-04', 1, [
    date('results', '2027-07-05', '2027-07-09'),
    date('diaries', '2027-07-07', '2027-07-08'),
    date('end', '2027-07-09'),
    date('saturday', '2027-07-10'),
  ]);
  const lanes = Object.fromEntries(week!.segments.map(({ item, lane }) => [item.id, lane]));
  expect(lanes).toEqual({ results: 0, diaries: 1, end: 1, saturday: 0 });
  expect(week!.lanes).toBe(2);
  // A label may go on over the days its lane leaves free, up to the next date or the week's end.
  const room = Object.fromEntries(week!.segments.map(({ item, room }) => [item.id, room]));
  expect(room).toEqual({ results: 0, diaries: 0, end: 1, saturday: 0 });
});

test('the rank decides who takes the upper lanes', () => {
  const items = [
    date('vacation', '2027-07-12', '2027-07-30'),
    date('review', '2027-07-12', '2027-07-13'),
  ];
  const [byLength] = weekRows('2027-07-11', 1, items);
  expect(byLength!.segments.map(({ item }) => item.id)).toEqual(['vacation', 'review']);
  const [ranked] = weekRows('2027-07-11', 1, items, (item) => (item.id === 'review' ? 0 : 1));
  expect(ranked!.segments.map(({ item, lane }) => [item.id, lane])).toEqual([
    ['review', 0],
    ['vacation', 1],
  ]);
});

test('a date drawn by its limits is a one-day mark on its first day and on its last', () => {
  const window = { ...date('results', '2027-07-06', '2027-07-21'), drawn: 'limits' as const };
  const rows = weekRows('2027-07-04', 3, [window]);
  expect(rows.map(({ segments }) => segments.map(({ item: _item, ...rest }) => rest))).toEqual([
    [
      {
        column: 3,
        span: 1,
        lane: 0,
        room: 4,
        continued: { before: false, after: false },
        edge: 'start',
      },
    ],
    // Nothing on the days between: the week in the middle has no lane for it.
    [],
    [
      {
        column: 4,
        span: 1,
        lane: 0,
        room: 3,
        continued: { before: false, after: false },
        edge: 'end',
      },
    ],
  ]);
  // Both marks may fall in the same week, each on its own day.
  const [week] = weekRows('2027-07-04', 1, [
    { ...date('stage', '2027-07-05', '2027-07-08'), drawn: 'limits' as const },
  ]);
  expect(week!.segments.map(({ column, edge }) => [column, edge])).toEqual([
    [2, 'start'],
    [5, 'end'],
  ]);
});

test('a week without dates has no lanes, and a date written backwards is left out', () => {
  const [week] = weekRows('2027-07-04', 1, [date('backwards', '2027-07-08', '2027-07-06')]);
  expect(week).toMatchObject({ segments: [], lanes: 0 });
});

test('months count across the turn of the year', () => {
  expect(addMonths('2027-12', 1)).toBe('2028-01');
  expect(addMonths('2027-01', -1)).toBe('2026-12');
  expect(monthEnd('2027-02')).toBe('2027-02-28');
  expect(monthEnd('2028-02')).toBe('2028-02-29');
  expect(monthsBetween('2026-12-14', '2027-02-01')).toEqual(['2026-12', '2027-01', '2027-02']);
});

test('the weeks of the months go from the Sunday before the first day to the week of the last', () => {
  const weeks = calendarWeeks(['2027-07'], [date('vacation', '2027-07-12', '2027-07-23')]);
  expect(weeks.map(({ days }) => days[0])).toEqual([
    '2027-06-27',
    '2027-07-04',
    '2027-07-11',
    '2027-07-18',
    '2027-07-25',
  ]);
  expect(weeks.map(({ lanes }) => lanes)).toEqual([0, 0, 1, 1, 0]);
});
