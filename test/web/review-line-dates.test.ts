import { expect, test } from 'vitest';
import { lineDates, numericRange } from '../../web/features/reviews/line-dates.ts';

const span = (start: string, end = start) => ({ start, end });

test('a date reads in numbers, the month written once when the span stays in it', () => {
  expect(numericRange(span('2027-02-19'), 2027)).toBe('19/02');
  expect(numericRange(span('2027-05-17', '2027-05-21'), 2027)).toBe('17–21/05');
  expect(numericRange(span('2027-02-28', '2027-03-03'), 2027)).toBe('28/02–03/03');
});

test('only a date outside the calendar year says its year', () => {
  expect(numericRange(span('2026-12-20', '2027-01-08'), 2027)).toBe('20/12/26–08/01');
  expect(numericRange(span('2028-01-10', '2028-01-14'), 2027)).toBe('10–14/01/28');
  expect(numericRange(span('2028-01-10'), 2027)).toBe('10/01/28');
});

test('a line shows two dates and counts the rest, a span repeated for several offers once', () => {
  expect(lineDates([], 2027)).toEqual({ labels: [], more: 0 });
  expect(
    lineDates(
      [span('2027-05-17', '2027-05-21'), span('2027-09-13', '2027-09-17'), span('2027-12-14')],
      2027,
    ),
  ).toEqual({ labels: ['17–21/05', '13–17/09'], more: 1 });
  expect(
    lineDates([span('2027-12-22', '2027-12-23'), span('2027-12-22', '2027-12-23')], 2027),
  ).toEqual({ labels: ['22–23/12'], more: 0 });
});
