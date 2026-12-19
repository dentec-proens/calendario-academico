/**
 * What keeps a review from being forwarded for publication. `content` and `unmet` leave returning
 * as the only way out; the others wait for the reviewer to finish the parecer.
 */
export type ConclusionBlockKind = 'content' | 'reassessment' | 'unsaved' | 'missing' | 'unmet';

export type ConclusionBlock = {
  kind: ConclusionBlockKind;
  /** The whole reason, as the refusal of the mutation states it. */
  message: string;
  /**
   * The reason in one line, for a place beside the decision: the pendencies are counted there and
   * listed where there is room to read them.
   */
  brief: string;
};

/** Whether the block leaves returning to the campus as the only decision. */
export const onlyReturnRemains = (kind: ConclusionBlockKind) =>
  kind === 'content' || kind === 'unmet';

/**
 * Why a review cannot be forwarded for publication yet, or null when it can. The mutation enforces
 * this rule and the review page uses it to state the reason before the click, so both read the
 * same answer.
 */
export function conclusionBlock({
  contentIssues = [],
  reviewCurrent,
  reassessmentToConfirm = false,
  holder = true,
  criteria,
  entries,
}: {
  /**
   * The content pendencies under the rules and base in force, which only the campus corrects. A
   * submission has none, so only what changed during the review brings one.
   */
  contentIssues?: readonly string[];
  /** Whether a review was saved for this submission and still applies to its content. */
  reviewCurrent: boolean;
  /**
   * Whether a parecer is saved but answers an earlier submission, calendar version or base: saving
   * changes nothing there, only confirming the reassessment does.
   */
  reassessmentToConfirm?: boolean;
  /** Whether who asks holds the parecer: only its holder confirms the reassessment. */
  holder?: boolean;
  criteria: readonly { id: string }[];
  entries: readonly { id: string; reviewed?: boolean; status: string }[];
}): ConclusionBlock | null {
  if (contentIssues.length)
    return block(
      'content',
      `${
        contentIssues.length === 1
          ? 'O calendário tem uma pendência que só o campus corrige:'
          : `O calendário tem ${contentIssues.length} pendências que só o campus corrige. A primeira:`
      } “${contentIssues[0]}” Devolva o calendário ao campus.`,
      `${
        contentIssues.length === 1
          ? 'Há 1 pendência que só o campus corrige'
          : `Há ${contentIssues.length} pendências que só o campus corrige`
      }: devolva o calendário.`,
    );
  if (!reviewCurrent)
    return reassessmentToConfirm
      ? block(
          'reassessment',
          `O parecer salvo é de uma situação anterior do calendário: ${
            holder ? 'confirme a reavaliação' : 'assuma o parecer e confirme a reavaliação'
          } antes de encaminhar para publicação.`,
        )
      : block('unsaved', 'Salve o parecer deste envio antes de encaminhar para publicação.');
  const missing = criteria.filter((criterion) => {
    const entry = entries.find((item) => item.id === criterion.id);
    return !entry?.reviewed || entry.status === 'PENDENTE';
  }).length;
  if (missing)
    return block(
      'missing',
      `${missing === 1 ? 'Falta 1 critério' : `Faltam ${missing} critérios`}: avalie todos antes de encaminhar para publicação.`,
    );
  if (entries.some((entry) => entry.status === 'NAO_ATENDIDO'))
    return block(
      'unmet',
      'Há critério não atendido: o calendário só pode ser devolvido ao campus.',
    );
  return null;
}

const block = (kind: ConclusionBlockKind, message: string, brief = message): ConclusionBlock => ({
  kind,
  message,
  brief,
});
