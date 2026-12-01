import { describe, expect, it } from 'vitest';
import { FormDrafts } from '../../web/shared/forms/drafts.tsx';

describe('form draft lifecycle', () => {
  it('copies values and field metadata without sharing editable references', () => {
    const drafts = new FormDrafts('user-a');
    const state = { values: { name: 'Unidade' }, fieldMetaBase: { name: { isDirty: true } } };
    drafts.write('campus:new', state);
    state.values.name = 'Alterado fora do formulário';
    const restored = drafts.read('campus:new', state);
    expect(restored.values.name).toBe('Unidade');
    expect(restored.fieldMetaBase.name.isDirty).toBe(true);
    restored.values.name = 'Outra cópia';
    expect(drafts.read('campus:new', state).values.name).toBe('Unidade');
    expect(new FormDrafts('user-b').read('campus:new', { name: '' })).toEqual({ name: '' });
  });

  it('keeps an operation pending across form mounts and settles only its identity', () => {
    const drafts = new FormDrafts('user-a');
    const observed: Array<[string, string | undefined]> = [];
    drafts.onCompleted((key, { error }) => observed.push([key, error]));
    drafts.write('campus:new', { name: 'Unidade' });
    const operation = drafts.begin('campus:new')!;
    expect(drafts.pending('campus:new')).toBe(true);
    expect(drafts.begin('campus:new')).toBeNull();
    drafts.finish('campus:new', Symbol('other'));
    expect(drafts.pending('campus:new')).toBe(true);
    drafts.finish('campus:new', operation);
    expect(drafts.pending('campus:new')).toBe(false);
    expect(drafts.read('campus:new', { name: '' })).toEqual({ name: '' });
    expect(observed).toEqual([['campus:new', undefined]]);
  });

  it('hands what a submission returned to a form that edited the draft while it ran', () => {
    const drafts = new FormDrafts('user-a');
    const observed: unknown[] = [];
    drafts.onCompleted((_key, outcome) => observed.push(outcome));
    drafts.write('review:a', { values: { notes: 'Enviada' } });
    const operation = drafts.begin('review:a')!;
    drafts.write('review:a', { values: { notes: 'Digitada depois' } });
    drafts.finish('review:a', operation, undefined, { revision: 2 });
    // The later edit stays, and the result reaches whoever holds it.
    expect(drafts.read('review:a', {})).toEqual({ values: { notes: 'Digitada depois' } });
    expect(observed).toEqual([{ error: undefined, changed: true, result: { revision: 2 } }]);
  });

  it('keeps what a submission returned for the next form when none was there to take it', () => {
    const drafts = new FormDrafts('user-a');
    drafts.write('review:a', { values: { notes: 'Enviada' } });
    const operation = drafts.begin('review:a')!;
    drafts.write('review:a', { values: { notes: 'Digitada depois' } });
    drafts.finish('review:a', operation, undefined, { revision: 2 });
    expect(drafts.takeCompletion('review:a')).toEqual({
      error: undefined,
      changed: true,
      result: { revision: 2 },
    });
    expect(drafts.takeCompletion('review:a')).toBeUndefined();
    // Taken in by a mounted form, or by the one that submitted, it is not kept.
    drafts.onCompleted((key) => key === 'review:a');
    const taken = drafts.begin('review:a')!;
    drafts.write('review:a', { values: { notes: 'Outra edição' } });
    drafts.finish('review:a', taken, undefined, { revision: 3 });
    expect(drafts.takeCompletion('review:a')).toBeUndefined();
    const delivered = drafts.begin('review:b')!;
    drafts.write('review:b', { values: { notes: 'Editada' } });
    drafts.finish('review:b', delivered, undefined, { revision: 1 }, true);
    expect(drafts.takeCompletion('review:b')).toBeUndefined();
  });

  it('clears only drafts belonging to a discarded calendar session', () => {
    const drafts = new FormDrafts('user-a');
    drafts.write('calendar:a:period', { name: 'Bimestre' });
    drafts.write('calendar:a:event', { name: 'Evento' });
    drafts.write('calendar:b:event', { name: 'Outro calendário' });
    drafts.clearScope('calendar:a:');
    expect(drafts.read('calendar:a:period', { name: '' })).toEqual({ name: '' });
    expect(drafts.read('calendar:a:event', { name: '' })).toEqual({ name: '' });
    expect(drafts.read('calendar:b:event', { name: '' })).toEqual({ name: 'Outro calendário' });
  });

  it('retains the draft and exposes the failure to a remounted form for retry', () => {
    const drafts = new FormDrafts('user-a');
    const observed: string[] = [];
    drafts.onCompleted((_key, { error }) => {
      if (error) observed.push(error);
    });
    drafts.write('review:a', { notes: 'Evidência' });
    const operation = drafts.begin('review:a')!;
    drafts.finish('review:a', operation, 'Conflito de versão.');
    expect(drafts.read('review:a', { notes: '' })).toEqual({ notes: 'Evidência' });
    expect(observed).toEqual(['Conflito de versão.']);
    expect(drafts.begin('review:a')).not.toBeNull();
  });
});
