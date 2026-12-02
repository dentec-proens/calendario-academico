import { maximumNoteLength } from '../calendar/lifecycle.ts';

/**
 * The note a return starts with when the content has pendencies only the campus corrects: each one
 * whole, as far as the note holds, and how many more there are. The reviewer edits it before
 * returning, so nothing reaches the campus cut in the middle.
 */
export function pendencyNote(issues: readonly string[], limit = maximumNoteLength) {
  if (!issues.length) return '';
  const heading = 'O calendário tem pendências pela base e pelas regras vigentes:';
  const lines = [heading];
  for (const [index, issue] of issues.entries()) {
    const rest = issues.length - index - 1;
    const tail = rest ? `\n(e mais ${rest === 1 ? '1 pendência' : `${rest} pendências`})` : '';
    const next = [...lines, `- ${issue}`].join('\n');
    if ((next + tail).length > limit) {
      const left = issues.length - index;
      return `${lines.join('\n')}\n(e mais ${left === 1 ? '1 pendência' : `${left} pendências`})`;
    }
    lines.push(`- ${issue}`);
  }
  return lines.join('\n');
}
