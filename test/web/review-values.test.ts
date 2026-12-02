import { expect, test } from 'vitest';
import {
  adoptWithEdits,
  assumeSaved,
  initialDraft,
  reassessmentNotice,
  reassessmentToConfirm,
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
    baseIdentity: 'base-v3:abc',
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
      baseIdentity: 'base-v3:abc',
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
    previous: [
      {
        id: 'c',
        status: 'NAO_ATENDIDO',
        reviewed: true,
        notes: 'Edital ausente',
        rulesetVersion: 'consup-292-2027-v16',
      },
    ],
    rulesetVersion: 'consup-292-2027-v16',
  });
  expect(draft.conclusion).toMatch(/^Conclusão escrita pelo parecerista\./);
  expect(draft.conclusion).not.toBe('Inicial');
  expect(draft.dirty).toBe(false);
  expect(staleReason(support)).toBe(
    'Revisão desatualizada: as regras mudaram depois do último registro (v17): o critério “Critério c” voltou a “A avaliar”, e os demais foram mantidos. A avaliação anterior aparece no critério como referência. Avalie o critério reaberto: o parecer é salvo sozinho.',
  );
  // The criterion is assessed, not confirmed.
  expect(reassessmentToConfirm({ ...support, stale: true })).toBe(false);
});

test('rules that reopen every criterion send them all back, with the previous ones as context', () => {
  const support = opened('em_revisao', saved, 'all', undefined);
  const draft = initialDraft({
    ...support,
    review: { ...support.review!, rulesetVersion: undefined },
  });
  expect(draft.entries.every((item) => item.status === 'PENDENTE' && !item.reviewed)).toBe(true);
  expect(draft.entries.every((item) => item.notes === '')).toBe(true);
  expect(draft.reassessment!.previous.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  expect(draft.reassessment?.rulesetVersion).toBeUndefined();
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

test('the reassessment the saved parecer carries comes back when it is opened again', () => {
  const support = opened('em_revisao', saved, ['c']);
  const before = initialDraft(support);
  // Saved under v17 with "c" still to assess: the server keeps what the rules reopened.
  const after = {
    ...support,
    review: {
      ...support.review!,
      rulesetVersion: 'consup-292-2027-v17',
      entries: before.entries,
      reassessment: before.reassessment,
    },
    reopenedCriteria: null,
    stale: false,
  } as ReviewSupport;
  const reopened = initialDraft(after, before.round + 1);
  expect(reopened.reassessment).toEqual(before.reassessment);
  expect(entry(reopened, 'c')).toMatchObject({ status: 'PENDENTE', reviewed: false });
  expect(reassessmentNotice(after.criteria, reopened.reassessment!)).toBe(
    'As regras mudaram depois da avaliação anterior, feita com regras v16: o critério “Critério c” voltou a “A avaliar”. A avaliação anterior aparece no critério como referência.',
  );
});

test('rules changing again join the criteria they reopen to those still carried', () => {
  const carried = {
    reopened: ['c'],
    rulesetVersion: 'consup-292-2027-v15',
    previous: [
      {
        id: 'c',
        status: 'NAO_ATENDIDO',
        reviewed: true,
        notes: 'Edital ausente',
        rulesetVersion: 'consup-292-2027-v15',
      },
    ],
  };
  const pendingC = saved.map((item) =>
    item.id === 'c' ? { id: 'c', status: 'PENDENTE', reviewed: false, notes: '' } : item,
  );
  const support = opened('em_revisao', pendingC, ['a', 'c']);
  const draft = initialDraft({
    ...support,
    review: { ...support.review!, reassessment: carried },
  } as ReviewSupport);
  expect(draft.reassessment).toEqual({
    reopened: ['c', 'a'],
    rulesetVersion: 'consup-292-2027-v15',
    previous: [
      // Still pending, "c" keeps its oldest reference; "a" was assessed under v16.
      carried.previous[0],
      {
        id: 'a',
        status: 'ATENDIDO',
        reviewed: true,
        notes: 'Decisão',
        rulesetVersion: 'consup-292-2027-v16',
      },
    ],
  });
});

test('a change of calendar, base or submission is confirmed, never typed again', () => {
  const current = { ...opened('em_revisao', saved), rulesetVersion: 'consup-292-2027-v16' };
  const moved = {
    ...current,
    calendar: { year: 2027, version: 2 },
    stale: true,
  } as ReviewSupport;
  expect(reassessmentToConfirm(moved)).toBe(true);
  expect(staleReason(moved)).toBe(
    'Revisão desatualizada: o calendário ou a base institucional mudou depois do último registro. Reavalie os critérios e confirme a reavaliação em “Confirmo que reavaliei” ou ao encaminhar para publicação ou devolver: até lá, o parecer salvo não vale para a situação atual.',
  );
  const resubmitted = { ...current, submission: { id: 'outro' }, stale: true } as ReviewSupport;
  expect(staleReason(resubmitted)).toMatch(/o parecer salvo é de um envio anterior/);
  expect(reassessmentToConfirm({ ...moved, status: 'revisado' } as ReviewSupport)).toBe(false);
  // The draft starts from what was saved: nothing is reopened by a new calendar version.
  expect(initialDraft(moved).entries).toEqual(initialDraft(current as ReviewSupport).entries);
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
  // After a new calendar version, the save keeps the stamps until the reassessment is confirmed.
  const moved = { ...support, calendar: { year: 2027, version: 2 } } as ReviewSupport;
  const kept = assumeSaved(moved, draft, 2)!;
  expect(kept.review).toMatchObject({ revision: 2, calendarVersion: 1 });
  expect(kept.stale).toBe(true);
});

test('rules adopted while a save ran reopen their criteria and keep what was typed in the others', () => {
  const support = { ...opened('em_revisao', saved), stale: false } as ReviewSupport;
  const draft = initialDraft(support);
  const typed = {
    ...draft,
    dirty: true,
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
  expect(adopted.dirty).toBe(true);
  expect(adopted.reassessment?.reopened).toEqual(['c']);
  // Without new rules, what was typed stays as it is.
  const current = { ...updated, reopenedCriteria: null, stale: false } as ReviewSupport;
  expect(adoptWithEdits(typed, current)).toEqual({ ...typed, opened: current });
});
