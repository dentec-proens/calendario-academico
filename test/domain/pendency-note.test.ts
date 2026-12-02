import { expect, test } from 'vitest';
import { pendencyNote } from '../../src/domain/reviews/pendency-note.ts';

test('the note lists every pendency the campus corrects', () => {
  expect(pendencyNote(['Faltam férias escolares.', 'Confirme a semana letiva.'])).toBe(
    'O calendário tem pendências pela base e pelas regras vigentes:\n- Faltam férias escolares.\n- Confirme a semana letiva.',
  );
});

test('past the limit, the note keeps whole pendencies and counts the others', () => {
  const issues = ['A'.repeat(40), 'B'.repeat(40), 'C'.repeat(40)];
  const note = pendencyNote(issues, 130);
  expect(note).toContain(`- ${'A'.repeat(40)}`);
  expect(note).not.toContain('B');
  expect(note.endsWith('(e mais 2 pendências)')).toBe(true);
  expect(note.length).toBeLessThanOrEqual(130);
});
