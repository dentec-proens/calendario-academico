import { expect, test } from 'vitest';
import { criteriaToReturn } from '../../src/domain/reviews/returned-criteria.ts';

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
