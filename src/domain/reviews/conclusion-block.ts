/**
 * Why a review cannot be concluded yet, or null when it can. The mutation enforces this rule and
 * the review page uses it to state the reason before the click, so both read the same answer.
 */
export function conclusionBlock({
  baseCompatible,
  contentIssues = [],
  reviewCurrent,
  reassessmentToConfirm = false,
  holder = true,
  criteria,
  entries,
}: {
  /** Whether the institutional base still matches the one the calendar was submitted with. */
  baseCompatible: boolean;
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
}) {
  if (!baseCompatible)
    return 'A base institucional mudou depois do envio. Devolva o calendário ao campus.';
  if (contentIssues.length)
    return `${
      contentIssues.length === 1
        ? 'O calendário tem uma pendência que só o campus corrige:'
        : `O calendário tem ${contentIssues.length} pendências que só o campus corrige. A primeira:`
    } “${contentIssues[0]}” Devolva o calendário ao campus.`;
  if (!reviewCurrent)
    return reassessmentToConfirm
      ? `O parecer salvo é de uma situação anterior do calendário: ${
          holder ? 'confirme a reavaliação' : 'assuma o parecer e confirme a reavaliação'
        } antes de concluir a revisão.`
      : 'Salve o parecer deste envio antes de concluir a revisão.';
  const missing = criteria.filter((criterion) => {
    const entry = entries.find((item) => item.id === criterion.id);
    return !entry?.reviewed || entry.status === 'PENDENTE';
  }).length;
  if (missing)
    return `${missing === 1 ? 'Falta 1 critério' : `Faltam ${missing} critérios`}: avalie todos antes de concluir.`;
  if (entries.some((entry) => entry.status === 'NAO_ATENDIDO'))
    return 'Há critério não atendido. Devolva o calendário ao campus para ajuste.';
  return null;
}
