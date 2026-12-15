import { expect, test } from 'vitest';
import {
  criteriaToReturn,
  groupReturnedCriteria,
  isAdjustmentCriterion,
} from '../../src/domain/reviews/returned-criteria.ts';

const criteria = [
  { id: 'a', title: 'Primeiro' },
  { id: 'b', title: 'Segundo' },
  { id: 'c', title: 'Terceiro' },
  { id: 'd', title: 'Quarto' },
  { id: 'e', title: 'Quinto' },
  { id: 'f', title: 'Sexto' },
  { id: 'g', title: 'Sétimo' },
  { id: 'h', title: 'Oitavo' },
  { id: 'i', title: 'Nono' },
];
const entry = (id: string, status: string, notes = '', reviewed = true) => ({
  id,
  status,
  notes,
  reviewed,
});
const current = { submissionId: 'round-2', rulesetVersion: 'consup-292-2027-v9' };

test('returns assessed "Não atendido" criteria and any criterion carrying an observation, in criteria order', () => {
  const review = {
    submissionId: 'round-2',
    rulesetVersion: 'consup-292-2027-v9',
    entries: [
      entry('c', 'NAO_ATENDIDO', '  Observação.  '),
      entry('a', 'NAO_ATENDIDO'),
      // Unreviewed with no notes is just a system suggestion: never sent to the campus.
      entry('b', 'NAO_ATENDIDO', '   ', false),
      // Pending ("A avaliar") with reviewer notes: sent as clarification.
      entry('d', 'PENDENTE', '  Confirmar atividade.  ', false),
      // Met ("Atendido") with reviewer notes: still sent as clarification so the campus reads it.
      entry('e', 'ATENDIDO', 'Ata aprovada com ressalvas.', true),
      // Met without notes: not sent.
      entry('f', 'ATENDIDO', '', true),
      // Not applicable with notes: sent as clarification; without notes: not sent.
      entry('g', 'NAO_APLICAVEL', 'Justificativa.', true),
      entry('h', 'NAO_APLICAVEL', '', true),
      // Unreviewed entry with status NAO_ATENDIDO + notes: normalized to PENDENTE (clarification).
      entry('i', 'NAO_ATENDIDO', 'Nota em rascunho.', false),
    ],
  };
  const result = criteriaToReturn(criteria, review, current);
  expect(result).toEqual([
    { criterionId: 'a', title: 'Primeiro', status: 'NAO_ATENDIDO' },
    { criterionId: 'c', title: 'Terceiro', status: 'NAO_ATENDIDO', note: 'Observação.' },
    { criterionId: 'd', title: 'Quarto', status: 'PENDENTE', note: 'Confirmar atividade.' },
    {
      criterionId: 'e',
      title: 'Quinto',
      status: 'ATENDIDO',
      note: 'Ata aprovada com ressalvas.',
    },
    { criterionId: 'g', title: 'Sétimo', status: 'NAO_APLICAVEL', note: 'Justificativa.' },
    { criterionId: 'i', title: 'Nono', status: 'PENDENTE', note: 'Nota em rascunho.' },
  ]);

  const grouped = groupReturnedCriteria(result);
  expect(grouped.adjustments.map((item) => item.criterionId)).toEqual(['a', 'c']);
  expect(grouped.clarifications.map((item) => item.criterionId)).toEqual(['d', 'e', 'g', 'i']);

  // Legacy entries without `status` are treated as mandatory adjustments.
  expect(isAdjustmentCriterion({})).toBe(true);
  expect(isAdjustmentCriterion({ status: 'NAO_ATENDIDO' })).toBe(true);
  expect(isAdjustmentCriterion({ status: 'PENDENTE' })).toBe(false);
  expect(isAdjustmentCriterion({ status: 'ATENDIDO' })).toBe(false);

  expect(criteriaToReturn(criteria, null, current)).toEqual([]);
  expect(criteriaToReturn(criteria, { ...review, submissionId: 'round-1' }, current)).toEqual([]);
  expect(
    criteriaToReturn(criteria, { ...review, rulesetVersion: 'consup-292-2027-v1' }, current),
  ).toEqual([]);
});
