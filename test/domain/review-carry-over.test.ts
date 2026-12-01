import { expect, test } from 'vitest';
import { assessed, carryOver } from '../../src/domain/reviews/carry-over.ts';

const criteria = [{ id: 'I' }, { id: 'VIII' }, { id: 'IX' }];
const entries = [
  { id: 'I', status: 'ATENDIDO', reviewed: true, notes: 'Conferido' },
  { id: 'VIII', status: 'NAO_ATENDIDO', reviewed: true, notes: 'Sem o edital' },
  { id: 'XX', status: 'ATENDIDO', reviewed: true, notes: 'Critério que saiu' },
];
const outcomes = (reopened: Parameters<typeof carryOver>[2]) =>
  carryOver(criteria, entries, reopened).map(({ id, outcome }) => [id, outcome]);

test('only the criteria the rules reopened leave their saved entries behind', () => {
  expect(outcomes(['VIII'])).toEqual([
    ['I', 'kept'],
    ['VIII', 'reopened'],
    ['IX', 'kept'],
  ]);
  const [first, second] = carryOver(criteria, entries, ['VIII']);
  expect(first.saved).toBe(entries[0]);
  // A reopened entry is still at hand, as context for the reviewer.
  expect(second.saved).toBe(entries[1]);
});

test('every criterion goes back when the rules reopened them all, none under equivalent rules', () => {
  expect(outcomes('all').map(([, outcome]) => outcome)).toEqual([
    'reopened',
    'reopened',
    'reopened',
  ]);
  expect(outcomes(null).map(([, outcome]) => outcome)).toEqual(['kept', 'kept', 'kept']);
  expect(outcomes([]).map(([, outcome]) => outcome)).toEqual(['kept', 'kept', 'kept']);
});

test('the current criteria decide: a criterion without an entry has nothing saved', () => {
  const carried = carryOver(criteria, entries, ['XX']);
  expect(carried.map(({ id }) => id)).toEqual(['I', 'VIII', 'IX']);
  expect(carried[2]).toEqual({ id: 'IX', outcome: 'kept', saved: null });
});

test('only an assessment counts, never a suggestion or a pending criterion', () => {
  expect(assessed(entries[0])).toBe(true);
  expect(assessed({ ...entries[0], reviewed: false })).toBe(false);
  expect(assessed({ ...entries[0], status: 'PENDENTE' })).toBe(false);
  expect(assessed(null)).toBe(false);
});
