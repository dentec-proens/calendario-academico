import { expect, test } from 'vitest';
import { conclusionBlock, onlyReturnRemains } from '../../src/domain/reviews/conclusion-block.ts';

const message = (...args: Parameters<typeof conclusionBlock>) =>
  conclusionBlock(...args)?.message ?? null;
const kind = (...args: Parameters<typeof conclusionBlock>) => conclusionBlock(...args)?.kind;

const criteria = [{ id: 'I' }, { id: 'II' }];
const confirmed = (id: string, status = 'ATENDIDO') => ({ id, reviewed: true, status });
const ready = {
  reviewCurrent: true,
  criteria,
  entries: [confirmed('I'), confirmed('II')],
};

test('a saved, current and fully confirmed review can be concluded', () => {
  expect(message(ready)).toBeNull();
});

test('a content pendency points to returning, before the review, and quotes the first', () => {
  expect(message({ ...ready, contentIssues: ['Faltam férias.'], reviewCurrent: false })).toBe(
    'O calendário tem uma pendência que só o campus corrige: “Faltam férias.” Devolva o calendário ao campus.',
  );
  expect(message({ ...ready, contentIssues: ['Faltam férias.', 'Outra.'] })).toMatch(
    /^O calendário tem 2 pendências que só o campus corrige\. A primeira: “Faltam férias\.”/,
  );
  // Beside the decision the reason is one line: the pendencies are counted, not quoted.
  expect(conclusionBlock({ ...ready, contentIssues: ['Faltam férias.', 'Outra.'] })?.brief).toBe(
    'Há 2 pendências que só o campus corrige: devolva o calendário.',
  );
  expect(conclusionBlock({ ...ready, entries: [] })?.brief).toMatch(/^Faltam 2 critérios/);
});

test('a review not saved for this submission asks for saving before counting criteria', () => {
  expect(message({ ...ready, reviewCurrent: false, entries: [] })).toMatch(/^Salve/);
});

test('a parecer of an earlier situation asks for the reassessment, which saving would not give', () => {
  expect(message({ ...ready, reviewCurrent: false, reassessmentToConfirm: true })).toMatch(
    /: confirme a reavaliação/,
  );
  // Only the holder confirms it: anyone else is told to assume the parecer first.
  expect(
    message({
      ...ready,
      reviewCurrent: false,
      reassessmentToConfirm: true,
      holder: false,
    }),
  ).toMatch(/assuma o parecer e confirme a reavaliação/);
});

test('the reason counts the criteria missing, confirmed or still pending', () => {
  expect(message({ ...ready, entries: [confirmed('I')] })).toMatch(/^Falta 1 critério:/);
  expect(
    message({
      ...ready,
      entries: [{ id: 'I', reviewed: false, status: 'ATENDIDO' }, confirmed('II', 'PENDENTE')],
    }),
  ).toMatch(/^Faltam 2 critérios:/);
});

test('a criterion not met leaves returning the calendar as the only decision', () => {
  const unmet = { ...ready, entries: [confirmed('I'), confirmed('II', 'NAO_ATENDIDO')] };
  expect(message(unmet)).toMatch(/só pode ser devolvido ao campus/);
  expect(onlyReturnRemains(kind(unmet)!)).toBe(true);
});

test('only an unmet criterion or a content pendency leaves returning as the only decision', () => {
  expect(onlyReturnRemains(kind({ ...ready, contentIssues: ['Faltam férias.'] })!)).toBe(true);
  // A parecer still being filled in or saved emphasises neither decision.
  expect(onlyReturnRemains(kind({ ...ready, entries: [confirmed('I')] })!)).toBe(false);
  expect(onlyReturnRemains(kind({ ...ready, reviewCurrent: false })!)).toBe(false);
  expect(
    onlyReturnRemains(kind({ ...ready, reviewCurrent: false, reassessmentToConfirm: true })!),
  ).toBe(false);
});
