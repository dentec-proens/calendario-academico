import { expect, test } from 'vitest';
import {
  acknowledgementLabel,
  adoptWithEdits,
  assumeSaved,
  initialDraft,
  reassessmentNotice,
  staleReason,
  type ReviewSupport,
} from '../../web/features/reviews/review-values.ts';

const opened = (
  status: string,
  entries: object[],
  reopenedCriteria: ReviewSupport['reopenedCriteria'] = null,
  saved = 'consup-292-2027-v16',
) =>
  ({
    status,
    rulesetVersion: 'consup-292-2027-v17',
    source: { norm: 'Norma' },
    calendar: { year: 2027, version: 1 },
    catalogueRevision: 1,
    submission: { id: 'envio' },
    initialConclusion: 'Inicial',
    criteria: ['a', 'b', 'c'].map((id) => ({
      id,
      title: `Critério ${id}`,
      initial: { id, status: 'PENDENTE', notes: '', reviewed: false, finding: '' },
    })),
    review: {
      rulesetVersion: saved,
      submissionId: 'envio',
      calendarVersion: 1,
      catalogueRevision: 1,
      conclusion: 'Conclusão escrita pelo parecerista.',
      entries,
    },
    reopenedCriteria,
  }) as unknown as ReviewSupport;

const saved = [
  { id: 'a', status: 'ATENDIDO', reviewed: true, notes: 'Decisão' },
  { id: 'b', status: 'ATENDIDO', reviewed: false, notes: 'Mantida' },
  { id: 'c', status: 'NAO_ATENDIDO', reviewed: true, notes: 'Edital ausente' },
];
const entry = (draft: ReturnType<typeof initialDraft>, id: string) =>
  draft.entries.find((item) => item.id === id);

test('reopening keeps a decision and sends a saved suggestion back to the reviewer', () => {
  const draft = initialDraft(opened('em_revisao', saved));
  expect(entry(draft, 'a')).toMatchObject({ status: 'ATENDIDO', reviewed: true, notes: 'Decisão' });
  expect(entry(draft, 'b')).toMatchObject({
    status: 'PENDENTE',
    reviewed: false,
    notes: 'Mantida',
  });
  expect(entry(draft, 'c')).toMatchObject({ status: 'NAO_ATENDIDO', reviewed: true });
  expect(draft.conclusion).toBe('Conclusão escrita pelo parecerista.');
});

test('tightened rules reopen only their criteria, keeping the others and the conclusion', () => {
  const support = opened('em_revisao', saved, ['c']);
  const draft = initialDraft(support);
  expect(entry(draft, 'a')).toEqual({
    id: 'a',
    status: 'ATENDIDO',
    reviewed: true,
    notes: 'Decisão',
  });
  expect(entry(draft, 'c')).toEqual({ id: 'c', status: 'PENDENTE', reviewed: false, notes: '' });
  // The previous assessment is context beside the criterion, never part of what is saved.
  expect(draft.reassessment).toEqual({
    reopened: ['c'],
    previous: { c: { id: 'c', status: 'NAO_ATENDIDO', reviewed: true, notes: 'Edital ausente' } },
    rulesetVersion: 'consup-292-2027-v16',
  });
  expect(draft.conclusion).toMatch(/^Conclusão escrita pelo parecerista\./);
  expect(draft.conclusion).not.toBe('Inicial');
  expect(draft.dirty).toBe(false);
  expect(staleReason(support)).toBe(
    'Revisão desatualizada: as regras mudaram depois do último registro (v17): o critério “Critério c” voltou a “A avaliar”, e os demais foram mantidos. A avaliação anterior aparece no critério como referência. Reavalie e marque a caixa de reavaliação, abaixo da conclusão.',
  );
  expect(acknowledgementLabel(support)).toBe(
    'Reavaliei pelas novas regras o critério “Critério c” e confirmo os demais.',
  );
});

test('rules that reopen every criterion send them all back, with the previous ones as context', () => {
  const support = opened('em_revisao', saved, 'all', undefined);
  const draft = initialDraft({
    ...support,
    review: { ...support.review!, rulesetVersion: undefined },
  });
  expect(draft.entries.every((item) => item.status === 'PENDENTE' && !item.reviewed)).toBe(true);
  expect(draft.entries.every((item) => item.notes === '')).toBe(true);
  expect(Object.keys(draft.reassessment!.previous)).toEqual(['a', 'b', 'c']);
  expect(draft.reassessment?.rulesetVersion).toBeNull();
  expect(draft.dirty).toBe(false);
  expect(staleReason(support)).toContain('todos os critérios voltaram a “A avaliar”');
});

test('opening never counts as a change, even when the conclusion is recalculated', () => {
  const fresh = { ...opened('enviado', []), review: null };
  expect(initialDraft(fresh).dirty).toBe(false);
  expect(initialDraft(opened('em_revisao', saved, ['a', 'c'])).dirty).toBe(false);
});

test('consulting a closed parecer shows what was saved, whatever the rules adopted since', () => {
  const support = opened('revisado', saved, ['c']);
  const draft = initialDraft(support);
  expect(entry(draft, 'b')).toMatchObject({ status: 'ATENDIDO', reviewed: false });
  expect(entry(draft, 'c')).toMatchObject({
    status: 'NAO_ATENDIDO',
    reviewed: true,
    notes: 'Edital ausente',
  });
  expect(draft.conclusion).toBe('Conclusão escrita pelo parecerista.');
  expect(draft.reassessment).toBeNull();
  expect(staleReason(support)).toBe(
    'Revisão desatualizada: as regras mudaram depois do último registro (v17), alcançando o critério “Critério c”; o parecer mostra o que foi salvo.',
  );
});

test('a saved reassessment keeps what the rules reopened until another version is adopted', () => {
  const support = opened('em_revisao', saved, ['c']);
  const before = initialDraft(support);
  // Saved with the reassessment confirmed and "c" still to assess, the parecer is current again.
  const after = {
    ...support,
    review: { ...support.review!, rulesetVersion: 'consup-292-2027-v17' },
    reopenedCriteria: null,
    stale: false,
  } as ReviewSupport;
  const kept = initialDraft(after, before.round, before.reassessment);
  expect(kept.reassessment).toEqual(before.reassessment);
  expect(reassessmentNotice(after.criteria, kept.reassessment!)).toBe(
    'As regras mudaram depois da avaliação anterior, feita com regras v16: o critério “Critério c” voltou a “A avaliar”. A avaliação anterior aparece no critério como referência enquanto o parecer estiver aberto.',
  );
  // Adopting the parecer from another session starts from what it tells.
  expect(initialDraft(after, before.round + 1).reassessment).toBeNull();
});

test('a parecer saved but not read back goes on from the revision the save returned', () => {
  const support = opened('em_revisao', saved, ['c']);
  const draft = initialDraft(support);
  const assumed = assumeSaved(support, draft, 2)!;
  expect(assumed.review).toMatchObject({
    revision: 2,
    rulesetVersion: 'consup-292-2027-v17',
    entries: draft.entries,
  });
  expect(assumed).toMatchObject({ reopenedCriteria: null, stale: false });
  expect(assumeSaved({ ...support, review: null }, draft, 1)).toBeNull();
});

test('rules adopted while a save ran reopen their criteria and keep what was typed in the others', () => {
  const support = { ...opened('em_revisao', saved), stale: false } as ReviewSupport;
  const draft = initialDraft(support);
  const typed = {
    ...draft,
    dirty: true,
    acknowledgeStale: true,
    entries: draft.entries.map((item) =>
      item.id === 'b'
        ? { ...item, status: 'ATENDIDO' as const, reviewed: true, notes: 'Digitada' }
        : item.id === 'c'
          ? { ...item, notes: 'Digitada durante a gravação' }
          : item,
    ),
  };
  // Saved under v16, the parecer the save created is reopened by v17 in "c" only.
  const updated = { ...opened('em_revisao', saved, ['c']), stale: true } as ReviewSupport;
  const adopted = adoptWithEdits(typed, updated);
  expect(adopted.opened).toBe(updated);
  expect(entry(adopted, 'a')).toMatchObject({ status: 'ATENDIDO', notes: 'Decisão' });
  expect(entry(adopted, 'b')).toMatchObject({
    status: 'ATENDIDO',
    reviewed: true,
    notes: 'Digitada',
  });
  expect(entry(adopted, 'c')).toEqual({ id: 'c', status: 'PENDENTE', notes: '', reviewed: false });
  expect(adopted).toMatchObject({ dirty: true, acknowledgeStale: false });
  expect(adopted.reassessment?.reopened).toEqual(['c']);
  // Without new rules, what was typed stays as it is.
  const current = { ...updated, reopenedCriteria: null, stale: false } as ReviewSupport;
  expect(adoptWithEdits(typed, current)).toEqual({ ...typed, opened: current });
});
