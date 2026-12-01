import { expect, test } from 'vitest';
import { criteriaToReturn, initialReturnNote } from '../../src/domain/reviews/returned-criteria.ts';

const criteria = [
  { id: 'a', title: 'Primeiro' },
  { id: 'b', title: 'Segundo' },
  { id: 'c', title: 'Terceiro' },
];
const entry = (id: string, status: string, notes = '', reviewed = true) => ({
  id,
  status,
  notes,
  reviewed,
});
const current = { submissionId: 'round-2', rulesetVersion: 'consup-292-2027-v9' };

test('only an assessed "Não atendido" of this round and rules goes to the campus, in criteria order', () => {
  const review = {
    submissionId: 'round-2',
    rulesetVersion: 'consup-292-2027-v9',
    entries: [
      entry('c', 'NAO_ATENDIDO', '  Observação.  '),
      entry('a', 'NAO_ATENDIDO'),
      entry('b', 'NAO_ATENDIDO', 'Só sugestão', false),
    ],
  };
  expect(criteriaToReturn(criteria, review, current)).toEqual([
    { criterionId: 'a', title: 'Primeiro' },
    { criterionId: 'c', title: 'Terceiro', note: 'Observação.' },
  ]);
  expect(criteriaToReturn(criteria, null, current)).toEqual([]);
  expect(criteriaToReturn(criteria, { ...review, submissionId: 'round-1' }, current)).toEqual([]);
  expect(
    criteriaToReturn(criteria, { ...review, rulesetVersion: 'consup-292-2027-v1' }, current),
  ).toEqual([]);
});

const returned = [
  { criterionId: 'a', title: 'Primeiro' },
  { criterionId: 'c', title: 'Terceiro', note: 'Falta a data.' },
];

test('the note opens listing each criterion with its observation', () => {
  expect(initialReturnNote(returned, 4000)).toEqual({
    note: 'Critérios não atendidos:\n- Primeiro\n- Terceiro: Falta a data.',
    added: 2,
    left: [],
  });
  expect(initialReturnNote([], 4000)).toEqual({ note: '', added: 0, left: [] });
});

test('only whole criteria enter a note at its limit, naming the ones left out', () => {
  const limit = 'Critérios não atendidos:\n- Primeiro'.length;
  expect(initialReturnNote(returned, limit)).toEqual({
    note: 'Critérios não atendidos:\n- Primeiro',
    added: 1,
    left: ['Terceiro'],
  });
  expect(initialReturnNote(returned, 8)).toEqual({
    note: '',
    added: 0,
    left: ['Primeiro', 'Terceiro'],
  });
});
