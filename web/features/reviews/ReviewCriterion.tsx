import { Check, X } from 'lucide-react';
import { assessmentSituation } from '#src/domain/reviews/criteria.ts';
import type { reviews } from '../../shared/convex/reviews.ts';
import { ChoiceGroup } from '../../components/ui/ChoiceGroup.tsx';
import { TextAreaField } from '../../components/ui/Field.tsx';
import { StatusBadge } from '../../components/ui/Feedback.tsx';
import ReviewEvidence, { RuleScope, type Criterion } from './ReviewEvidence.tsx';
import type { lineDates } from './line-dates.ts';

type Entry = Parameters<typeof reviews.save>[1]['entries'][number];

const assessmentOptions = [
  { value: 'PENDENTE', label: 'A avaliar' },
  { value: 'ATENDIDO', label: 'Atendido' },
  { value: 'NAO_ATENDIDO', label: 'Não atendido' },
  { value: 'NAO_APLICAVEL', label: 'Não aplicável' },
] as const;

const suggestionLabels: Record<NonNullable<Criterion['suggestion']>, string> = {
  ATENDIDO: 'atendido',
  NAO_ATENDIDO: 'não atendido',
  NAO_APLICAVEL: 'não aplicável',
};

/**
 * Where the assessment stands, said by a mark before the title so a closed criterion tells it too:
 * a filled check or cross for a decision, a hollow circle for what is still to assess and a
 * slashed one for what does not apply. The mark is drawn by the stylesheet; its name is the text.
 */
const situations = {
  PENDENTE: { label: 'A avaliar', glyph: null },
  ATENDIDO: { label: 'Atendido', glyph: <Check size={11} strokeWidth={3.5} aria-hidden /> },
  NAO_ATENDIDO: { label: 'Não atendido', glyph: <X size={11} strokeWidth={3.5} aria-hidden /> },
  NAO_APLICAVEL: { label: 'Não aplicável', glyph: null },
} as const;

/**
 * One criterion of the list. Closed, it is a line: where its assessment stands, its title, its
 * source and the dates the calendar registers for it. Open, the line heads what the reviewer
 * reads, top to bottom: the rule, what the calendar registers, the assessment and the observation.
 * One is open at a time, so the reviewer reads the rule beside the calendar and never loses the
 * list, unless they ask for all of them; the current one, which the calendar follows, then stands
 * out among the others.
 */
export default function ReviewCriterion({
  calendarYear,
  criterion,
  entry,
  dates,
  changed,
  busy,
  hidden,
  open,
  expanded,
  onOpen,
  reopened,
  returned,
  previous,
  onChange,
}: {
  calendarYear: number;
  criterion: Criterion;
  entry: Entry;
  /** The dates the calendar registers for it, as its line tells them. */
  dates: ReturnType<typeof lineDates>;
  changed: boolean;
  busy: boolean;
  /** Left out by the filter, keeping what the reviewer opened in it. */
  hidden: boolean;
  /** The current criterion: the one the address keeps and the calendar follows. */
  open: boolean;
  /** Shows what it holds: always so when current, and with every criterion open. */
  expanded: boolean;
  /** Asks the list to make this criterion the current one. */
  onOpen: () => void;
  /** The rules changed this criterion after the parecer was saved, so it is assessed again. */
  reopened: boolean;
  /** The return this submission answers carried it as unmet, with this observation. */
  returned?: { sequence: number; note?: string };
  /** What the saved parecer said about it under the rules it was saved with, as context. */
  previous?: { entry: Entry; rules: string };
  onChange: <K extends 'status' | 'notes'>(field: K, value: Entry[K]) => void;
}) {
  const pending = entry.status === 'PENDENTE';
  // Only a suggestion saved before choosing became the assessment, in a parecer now closed.
  const proposal = !pending && !entry.reviewed;
  const situation = proposal
    ? 'Proposta automática, não confirmada'
    : pending
      ? changed
        ? 'A avaliar · por salvar'
        : 'A avaliar'
      : changed
        ? 'Por salvar'
        : 'Salvo';
  const suggestionId = `criterion-suggestion-${criterion.id}`;
  const panelId = `criterion-panel-${criterion.id}`;
  const current = assessmentSituation(entry) as keyof typeof situations;
  const { label, glyph } = situations[current] ?? situations.PENDENTE;

  return (
    <li
      className="review-item"
      data-criterion={criterion.id}
      data-open={open || undefined}
      data-expanded={expanded || undefined}
      aria-labelledby={`criterion-title-${criterion.id}`}
      hidden={hidden}
    >
      <div className="review-item__line">
        <div className="review-item__name">
          <h5 id={`criterion-title-${criterion.id}`}>
            {/* One criterion is always current: it cannot be closed, only replaced. */}
            <button
              type="button"
              className="review-item__toggle"
              aria-expanded={expanded}
              aria-controls={expanded ? panelId : undefined}
              aria-current={open || undefined}
              aria-disabled={open || undefined}
              onClick={() => {
                if (!open) onOpen();
              }}
            >
              <span
                className="review-item__mark"
                data-situation={current}
                role="img"
                aria-label={label}
              >
                {glyph}
              </span>
              <span className="review-item__title">{criterion.title}</span>
            </button>
          </h5>
          <span className="review-item__source">{criterion.source}</span>
          {returned ? (
            <StatusBadge tone="warning" data-returned={criterion.id}>
              Devolvido no envio {returned.sequence}
            </StatusBadge>
          ) : null}
          {reopened ? (
            <StatusBadge tone="warning" data-reopened={criterion.id}>
              Regra alterada
            </StatusBadge>
          ) : null}
          {/* Open, the situation at the right says it; closed, only what waits to be saved shows. */}
          {changed && !expanded ? <StatusBadge tone="warning">Por salvar</StatusBadge> : null}
        </div>
        {expanded ? (
          <StatusBadge
            tone={changed ? 'warning' : !pending && !proposal ? 'success' : 'neutral'}
            data-origin={criterion.id}
          >
            {situation}
          </StatusBadge>
        ) : dates.labels.length ? (
          <span className="review-item__dates">
            {dates.labels.join(' · ')}
            {dates.more ? <span className="review-item__more"> +{dates.more}</span> : null}
          </span>
        ) : null}
      </div>
      {expanded ? (
        <div id={panelId} className="review-item__panel">
          {/* Under the title, the rule needs no heading of its own to say what it is. */}
          <div className="review-item__rule" data-rule={criterion.id}>
            {criterion.requirement ? <p>{criterion.requirement}</p> : null}
            <RuleScope scope={criterion.scope} />
          </div>
          {/* Under the rule, as wide as the list: the calendar beside it keeps its width. */}
          <section className="review-item__registered" data-registered={criterion.id}>
            <h6>Registrado no calendário</h6>
            <ReviewEvidence criterion={criterion} calendarYear={calendarYear} />
            {criterion.toCheck.length ? (
              <div className="review-item__check" data-check={criterion.id}>
                <p className="review-item__check-title">Confira</p>
                <ul>
                  {criterion.toCheck.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          <div className="review-item__evaluation" data-fields={criterion.id}>
            <div className="review-item__assessment">
              <ChoiceGroup
                label={`Avaliação: ${criterion.title}`}
                value={entry.status}
                options={assessmentOptions}
                disabled={busy}
                {...(criterion.suggestion ? { 'aria-describedby': suggestionId } : {})}
                onValueChange={(value) => onChange('status', value)}
              />
              {criterion.suggestion ? (
                <p
                  id={suggestionId}
                  className="review-item__suggestion"
                  data-suggestion={criterion.id}
                  data-tone={criterion.suggestion === 'NAO_ATENDIDO' ? 'warning' : undefined}
                >
                  Sugestão do sistema: {suggestionLabels[criterion.suggestion]}
                </p>
              ) : null}
            </div>
            {returned?.note ? (
              <p className="review-item__previous" data-returned-note={criterion.id}>
                Na devolução do envio {returned.sequence}: {returned.note}
              </p>
            ) : null}
            {previous ? (
              <p className="review-item__previous" data-previous={criterion.id}>
                Avaliação anterior ({previous.rules}):{' '}
                {previous.entry.reviewed
                  ? assessmentOptions.find((option) => option.value === previous.entry.status)
                      ?.label
                  : 'A avaliar'}
                {previous.entry.notes.trim() ? ` — ${previous.entry.notes.trim()}` : ''}
              </p>
            ) : null}
          </div>
          {/* Always there, one line tall: it grows with what the reviewer writes. */}
          <div className="review-item__notes">
            <TextAreaField
              label="Observações (opcional)"
              data-notes={criterion.id}
              disabled={busy}
              maxLength={2000}
              rows={1}
              placeholder="Observações (opcional): registre a evidência, o ajuste ou a orientação ao campus."
              value={entry.notes}
              onValueChange={(value) => onChange('notes', value)}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}
