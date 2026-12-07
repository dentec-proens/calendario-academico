import { assessmentCounts } from '#src/domain/reviews/criteria.ts';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { Check } from 'lucide-react';
import {
  compareContents,
  describeValue,
  type CalendarDiff,
  type DiffSide,
  type FieldChange,
  type ItemChange,
} from '#src/domain/calendar/diff.ts';
import type { Id } from '../../../convex/_generated/dataModel.js';
import type { CalendarStatus } from '#src/domain/calendar/lifecycle.ts';
import { Button } from '../../components/ui/Button.tsx';
import { updatedLabel } from '../../shared/dates.ts';
import { CalendarStatusBadge } from './LifecycleActions.tsx';
import { ReturnedCriteria } from './ReturnNote.tsx';
import { functions } from '../../shared/convex/client.ts';
import { submissionDates } from '../../shared/convex/calendar-dates.ts';
import './lifecycle.css';

type Listing = NonNullable<ReturnType<typeof useSubmissions>>;
type Submission = Listing['page'][number];

const decisionLabels: Record<string, string> = {
  withdrawn: 'Recolhido',
  returned: 'Devolvido',
  concluded: 'Encaminhado para publicação',
  reopened: 'Revisão reaberta',
  published: 'Publicado',
  unpublished: 'Despublicado',
};

function useSubmissions(calendarId: string, enabled = true) {
  return useQuery(
    functions.calendars.calendarSubmissions,
    enabled
      ? {
          id: calendarId as Id<'calendars'>,
          paginationOpts: { numItems: 100, cursor: null },
        }
      : 'skip',
  );
}

/** A submission copy never changes, so its subscription stays quiet during autosave. */
function useSubmissionSide(calendarId: string, submissionId: string | undefined) {
  const copy = useQuery(
    functions.calendars.submissionContent,
    submissionId
      ? {
          id: calendarId as Id<'calendars'>,
          submissionId: submissionId as Id<'calendarSubmissions'>,
        }
      : 'skip',
  );
  return useMemo(() => {
    if (!copy) return copy;
    const dated = submissionDates(copy);
    return {
      copy: dated,
      side: {
        state: dated.state,
        institutionalSnapshot: dated.institutionalSnapshot,
        catalogueRevision: dated.catalogueRevision,
      } as DiffSide,
    };
  }, [copy]);
}

const outcome = (submission: Submission) => submission.decisions.at(-1)?.action;

/** What the base changed that the campus reads: its events, never its references. */
const baseEventChanges = (diff: CalendarDiff) => diff.base.events.length;

/** One line for the resubmission dialog, counting what the comparison in the editor lists. */
export function diffSummary(diff: CalendarDiff | null | undefined) {
  if (!diff) return '';
  const base = baseEventChanges(diff);
  if (!diff.campusChanges && !base) return 'Nenhuma alteração desde a devolução.';
  return `Desde a devolução: ${diff.campusChanges} alteração(ões) do campus${base ? ` e ${base} da base institucional` : ''}.`;
}

/**
 * Compares the current content of a returned calendar with the returned submission: what the
 * campus changed since the return. The diff is computed here, never by a reactive query.
 */
export function useReturnComparison(
  calendarId: string,
  returnedSubmissionId: string | undefined,
  current: DiffSide | null,
) {
  const base = useSubmissionSide(calendarId, returnedSubmissionId);
  return useMemo(
    () => (base && current ? compareContents(base.side, current) : null),
    [base, current],
  );
}

/**
 * What changed in the calendar since the return, below the return note and read on request. With
 * nothing changed it says nothing: the resubmission dialog tells that where it matters.
 */
export function ReturnComparison({
  calendarId,
  returnedSubmissionId,
  diff,
}: {
  calendarId: string;
  returnedSubmissionId: string;
  diff: CalendarDiff | null;
}) {
  // Counts what is listed below: the calendar's changes and the base's events, never its references.
  const changes = diff ? diff.campusChanges + baseEventChanges(diff) : 0;
  if (!diff || !changes) return null;
  return (
    <details
      className="submission-comparison return-comparison"
      id="return-comparison"
      data-calendar={calendarId}
      data-base={returnedSubmissionId}
    >
      <summary id="return-comparison-title">Alterações desde a devolução ({changes})</summary>
      <DiffView diff={diff} audience="campus" />
    </details>
  );
}

/**
 * The pair of submissions the reviewer compares: the submission under review, against by default
 * the returned submission it answers or the published calendar this new version would replace.
 */
export function useSubmissionComparison(calendarId: string, currentId: string | undefined) {
  const listing = useSubmissions(calendarId, !!currentId);
  // The base chosen for one submission; null is the choice not to compare. A new submission under
  // review starts again from its default.
  const [choice, setChoice] = useState<{ target: string; base: string | null } | null>(null);
  const page = listing?.page ?? [];
  // The submission under review, never just the latest: withdrawing a resubmission leaves a
  // returned calendar pointing back to the submission it was returned in.
  const target = currentId ?? page[0]?.id;
  // A returned calendar's default base is the submission under review itself: the reviewer then
  // compares it with the round it answered.
  const defaultBase =
    listing?.defaultBases.find((id) => id !== target) ??
    page.find((submission) => submission.id === target)?.previousSubmissionId;
  const chosen = choice && choice.target === target ? choice.base : undefined;
  const base = chosen === undefined ? defaultBase : (chosen ?? undefined);
  const choose = useCallback(
    (next: string | null) => {
      if (target) setChoice({ target, base: next });
    },
    [target],
  );
  const baseSide = useSubmissionSide(calendarId, base);
  // Without a base nothing is compared, so a first submission does not load its copy.
  const targetSide = useSubmissionSide(calendarId, base ? target : undefined);
  const diff = useMemo(
    () => (baseSide && targetSide ? compareContents(baseSide.side, targetSide.side) : null),
    [baseSide, targetSide],
  );
  return { listing, page, target, base, defaultBase, diff, choose };
}

export type SubmissionComparisonState = ReturnType<typeof useSubmissionComparison>;

/**
 * What changed since the default base, the figure the tab and the band show. Against a base the
 * reviewer chose, the count stays with the comparison, which names its pair.
 */
export function defaultChanges({ base, defaultBase, diff }: SubmissionComparisonState) {
  if (!base || base !== defaultBase || !diff) return '';
  const changes = diff.campusChanges + diff.baseChanges;
  return !changes
    ? 'Nenhuma alteração'
    : `${changes} ${changes === 1 ? 'alteração' : 'alterações'}`;
}

/** A withdrawn submission never serves as a base: it was taken back before any review. */
const withdrawn = (submission: Submission) => outcome(submission) === 'withdrawn';

/** The calendar state a decision leaves, for the colour of its badge. */
const decisionTones: Record<string, CalendarStatus | undefined> = {
  returned: 'devolvido',
  concluded: 'revisado',
  reopened: 'em_revisao',
  published: 'vigente',
  unpublished: 'revisado',
};

type TimelineEntry =
  | { kind: 'submission'; submission: Submission }
  | { kind: 'withdrawn'; submissions: Submission[] };

/** The submissions, newest first, with each run of withdrawn ones gathered in one entry. */
function timeline(page: Submission[], target: string | undefined) {
  const entries: TimelineEntry[] = [];
  for (const submission of page) {
    const last = entries.at(-1);
    if (submission.id === target || !withdrawn(submission))
      entries.push({ kind: 'submission', submission });
    else if (last?.kind === 'withdrawn') last.submissions.push(submission);
    else entries.push({ kind: 'withdrawn', submissions: [submission] });
  }
  return entries;
}

/** The reviewer's panel: what changed since the base, and the submissions to choose it from. */
export default function SubmissionComparison({
  calendarId,
  status,
  comparison,
}: {
  calendarId: string;
  /** The state of the calendar, which is the state of the submission under review. */
  status: CalendarStatus;
  comparison: SubmissionComparisonState;
}) {
  const { listing, page, target, base, defaultBase, diff, choose } = comparison;
  const titleRef = useRef<HTMLHeadingElement>(null);
  if (!listing) return <p className="help">Carregando os envios…</p>;
  if (!page.length) return null;
  const baseSubmission = page.find((submission) => submission.id === base);
  const basePublished = listing.related.find((item) => item.submissionId === base);
  const earlier = page.filter((submission) => submission.id !== target);
  const candidates =
    earlier.filter((submission) => !withdrawn(submission)).length + listing.related.length;
  // The comparison changes above the button that chose it: the reviewer is taken to its title.
  const select = (next: string | null) => {
    choose(next);
    titleRef.current?.focus();
  };
  const compareButton = (id: string, name: string) => (
    <Button
      variant="secondary"
      className="submission-entry__compare"
      aria-pressed={base === id}
      aria-label={`Comparar com ${name}`}
      onClick={() => select(base === id ? null : id)}
    >
      {base === id ? <Check size={16} aria-hidden="true" /> : null}
      Comparar
    </Button>
  );
  const row = (submission: Submission) => (
    <SubmissionEntry
      key={submission.id}
      calendarId={calendarId}
      submission={submission}
      current={submission.id === target ? status : undefined}
      isBase={submission.id === base}
      action={
        submission.id !== target && !withdrawn(submission)
          ? compareButton(submission.id, `o envio ${submission.sequence}`)
          : null
      }
    />
  );
  return (
    <div className="submission-panel">
      <section
        className="submission-comparison review-comparison"
        id="submission-comparison"
        aria-labelledby="submission-comparison-title"
      >
        <h3 id="submission-comparison-title" ref={titleRef} tabIndex={-1}>
          {baseSubmission
            ? `Alterações desde o envio ${baseSubmission.sequence}`
            : basePublished
              ? `Alterações desde o calendário publicado ${basePublished.name}`
              : base
                ? 'Alterações desde um envio anterior aos listados'
                : candidates || defaultBase
                  ? 'Sem comparação'
                  : 'Sem base para comparar'}
        </h3>
        {base ? (
          diff ? (
            <DiffView diff={diff} />
          ) : (
            <p className="help">Carregando a comparação…</p>
          )
        ) : candidates ? (
          <p className="help">Escolha abaixo o envio com que comparar este.</p>
        ) : earlier.length ? (
          <p className="help">
            {earlier.length === 1
              ? `O envio ${earlier[0].sequence} foi recolhido pelo campus antes da revisão e não serve de base.`
              : 'Os envios anteriores foram recolhidos pelo campus antes da revisão e não servem de base.'}
          </p>
        ) : (
          <p className="help">
            Primeiro envio deste calendário, sem calendário publicado para comparar.
          </p>
        )}
      </section>
      <section
        className="submission-history"
        id="submission-history"
        aria-labelledby="submission-history-title"
      >
        <h3 id="submission-history-title">Envios</h3>
        <ol className="submission-timeline" role="list">
          {timeline(page, target).map((entry) =>
            entry.kind === 'submission' ? (
              row(entry.submission)
            ) : entry.submissions.length === 1 ? (
              row(entry.submissions[0])
            ) : (
              <li
                key={entry.submissions[0].id}
                className="submission-entry submission-run"
                data-outcome="withdrawn"
              >
                <details>
                  <summary>
                    Envios {entry.submissions.at(-1)!.sequence}–{entry.submissions[0].sequence} ·
                    recolhidos pelo campus
                  </summary>
                  <ol className="submission-timeline" role="list">
                    {entry.submissions.map(row)}
                  </ol>
                </details>
              </li>
            ),
          )}
          {listing.related.map((item) => (
            <li
              key={item.submissionId}
              className="submission-entry"
              data-published={item.calendarId}
              data-base={item.submissionId === base || undefined}
            >
              <div className="submission-entry__head">
                <strong>Calendário publicado</strong>
                <span className="status-badge" data-status="vigente">
                  Publicado
                </span>
                {item.submissionId === base ? (
                  <span className="submission-entry__tag">Base da comparação</span>
                ) : null}
                {compareButton(item.submissionId, `o calendário publicado ${item.name}`)}
              </div>
              <p className="submission-entry__meta">{item.name}</p>
            </li>
          ))}
        </ol>
        {!listing.isDone ? (
          <p className="help">
            Mostrando os 100 envios mais recentes. Os anteriores continuam registrados.
          </p>
        ) : null}
      </section>
    </div>
  );
}

/** One submission: when and by whom it was sent, and each decision about it. */
function SubmissionEntry({
  calendarId,
  submission,
  current,
  isBase,
  action,
}: {
  calendarId: string;
  submission: Submission;
  /** The state of the calendar, given only for the submission under review. */
  current?: CalendarStatus;
  isBase: boolean;
  action: ReactNode;
}) {
  const last = outcome(submission);
  // A withdrawal says all there is about its submission, on the line of its sending.
  const [only] = submission.decisions;
  const taken = submission.decisions.length === 1 && only.action === 'withdrawn' ? only : null;
  return (
    <li
      className="submission-entry"
      data-submission={submission.sequence}
      data-outcome={current ? undefined : last}
      data-base={isBase || undefined}
      aria-current={current ? 'true' : undefined}
    >
      <div className="submission-entry__head">
        <strong>Envio {submission.sequence}</strong>
        {current ? (
          <CalendarStatusBadge status={current} />
        ) : (
          <span className="status-badge" data-status={last ? decisionTones[last] : undefined}>
            {last ? decisionLabels[last] : 'Sem decisão'}
          </span>
        )}
        {current ? <span className="submission-entry__tag">Este envio</span> : null}
        {isBase ? <span className="submission-entry__tag">Base da comparação</span> : null}
        {action}
      </div>
      <p className="submission-entry__meta">
        Enviado em {updatedLabel(submission.submittedAt)} por {submission.submittedBy}
        {taken
          ? ` · recolhido em ${updatedLabel(taken.at)}${taken.by ? ` por ${taken.by.name}` : ''}`
          : ''}
      </p>
      {submission.decisions.length && !taken ? (
        <ul className="submission-decisions" role="list">
          {submission.decisions.map((decision, index) => (
            <li key={index} data-decision={decision.action}>
              <p className="submission-entry__meta">
                {decisionLabels[decision.action]} em {updatedLabel(decision.at)}
                {decision.by ? ` por ${decision.by.name}` : ''}
              </p>
              {decision.note ? <p className="return-note-text">{decision.note}</p> : null}
              {decision.returnedCriteria?.length ? (
                <ReturnedCriteria criteria={decision.returnedCriteria} />
              ) : null}
              {decision.reviewRevision !== undefined ? (
                <DecisionReviewToggle
                  calendarId={calendarId}
                  submissionId={submission.id}
                  revision={decision.reviewRevision}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const reviewStatusLabels: Record<string, string> = {
  PENDENTE: 'Pendente',
  ATENDIDO: 'Atendido',
  NAO_ATENDIDO: 'Não atendido',
  NAO_APLICAVEL: 'Não aplicável',
};

/** The review a decision recorded, loaded only when opened. */
function DecisionReview({
  calendarId,
  submissionId,
  revision,
}: {
  calendarId: string;
  submissionId: string;
  revision: number;
}) {
  const review = useQuery(functions.reviews.submissionReview, {
    id: calendarId as Id<'calendars'>,
    submissionId: submissionId as Id<'calendarSubmissions'>,
    revision,
  });
  if (!review) return <p className="help">Carregando o parecer…</p>;
  const counts = Object.entries(assessmentCounts(review.entries));
  return (
    <div className="decision-review">
      <p>
        {review.reviewer.name} · {updatedLabel(review.updatedAt)} ·{' '}
        {counts
          .map(([status, count]) => `${count} ${reviewStatusLabels[status] ?? status}`)
          .join(', ')}
      </p>
      <p className="return-note-text">{review.conclusion}</p>
    </div>
  );
}

function DecisionReviewToggle(props: {
  calendarId: string;
  submissionId: string;
  revision: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary data-decision-review={props.revision}>Ver parecer (rev. {props.revision})</summary>
      {open ? <DecisionReview {...props} /> : null}
    </details>
  );
}

const sectionTitles = {
  offers: 'Ofertas',
  periods: 'Períodos letivos',
  events: 'Eventos do campus',
} as const;
const kindLabels: Record<ItemChange['kind'], string> = {
  added: 'Incluído',
  removed: 'Removido',
  changed: 'Alterado',
  reidentified: 'Alterado (identificador novo)',
};

function Fields({ fields }: { fields: FieldChange[] }) {
  if (!fields.length) return null;
  return (
    <ul className="diff-fields">
      {fields.map((field) => (
        <li key={field.field}>
          {field.label}: {field.text?.before ?? describeValue(field.field, field.before)} →{' '}
          {field.text?.after ?? describeValue(field.field, field.after)}
        </li>
      ))}
    </ul>
  );
}

function Items({ title, items }: { title: string; items: ItemChange[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h4>{title}</h4>
      <ul className="diff-list">
        {items.map((item) => (
          <li key={`${item.kind}:${item.id}`} data-kind={item.kind}>
            <strong>{kindLabels[item.kind]}:</strong> {item.name}
            <Fields fields={item.fields} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A ruleset reads by its version alone: the rest of its identifier repeats the norm. */
const fieldValue = (field: string, value: unknown) =>
  (field === 'rulesetVersion' && typeof value === 'string' && value.match(/-(v\d+)$/)?.[1]) ||
  describeValue(field, value);

function FieldSection({ title, fields }: { title: string; fields: FieldChange[] }) {
  if (!fields.length) return null;
  return (
    <section>
      <h4>{title}</h4>
      <ul className="diff-list">
        {fields.map((field) => (
          <li key={field.field} data-kind="changed">
            {field.label}: {field.text?.before ?? fieldValue(field.field, field.before)} →{' '}
            {field.text?.after ?? fieldValue(field.field, field.after)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What differs between two contents. The reviewer also reads what the base changed in its
 * references and the effect on counts and pending issues; the campus reads only what changed in
 * the calendar, since the rest is not its to act on.
 */
export function DiffView({
  diff,
  audience = 'reviewer',
}: {
  diff: CalendarDiff;
  audience?: 'reviewer' | 'campus';
}) {
  const { effect } = diff;
  const reidentified = [...diff.periods, ...diff.events].some(
    (item) => item.kind === 'reidentified',
  );
  const reviewer = audience === 'reviewer';
  const daysChanged = effect.teachingDays.filter((row) => row.before !== row.after);
  return (
    <div className="diff-view" data-unchanged={diff.unchanged || undefined}>
      {diff.unchanged ? <p>Nenhuma diferença entre os dois conteúdos.</p> : null}
      <Items title={sectionTitles.offers} items={diff.offers} />
      <FieldSection title="Semana letiva" fields={diff.week} />
      <Items title={sectionTitles.periods} items={diff.periods} />
      <Items title={sectionTitles.events} items={diff.events} />
      <FieldSection title="Observâncias" fields={diff.observances} />
      <Items title="Férias escolares" items={diff.vacations.school} />
      <Items title="Férias docentes" items={diff.vacations.teacher} />
      <FieldSection title="Férias docentes" fields={diff.vacations.total} />
      {reviewer ? <FieldSection title="Base institucional" fields={diff.base.fields} /> : null}
      <Items title="Eventos institucionais" items={diff.base.events} />
      {reidentified ? (
        <p className="help">
          Itens com identificador novo foram associados pela atividade e pelas ofertas. Fora disso,
          a correspondência individual não é garantida.
        </p>
      ) : null}
      {reviewer ? (
        <section>
          <h4>Efeito da mudança</h4>
          <p className="help">
            Calculado pelas regras atuais nos dois lados; sozinho, não comprova que a devolução foi
            atendida.
            {effect.rulesetDiffers
              ? ' As regras mudaram entre os dois lados, e parte da diferença pode vir daí.'
              : ''}
          </p>
          {daysChanged.length ? (
            <table className="diff-days">
              <caption>Dias letivos por oferta e período</caption>
              <thead>
                <tr>
                  <th scope="col">Oferta</th>
                  <th scope="col">Período</th>
                  <th scope="col">Antes</th>
                  <th scope="col">Depois</th>
                </tr>
              </thead>
              <tbody>
                {daysChanged.map((row) => (
                  <tr key={`${row.offerId}:${row.term}`}>
                    <td>{row.label}</td>
                    <td>{row.termLabel}</td>
                    <td>{row.before ?? 'indisponível'}</td>
                    <td>{row.after ?? 'indisponível'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="help" data-days-unchanged>
              {effect.teachingDays.length
                ? 'Dias letivos sem mudança.'
                : 'Contagem de dias letivos indisponível nos dois lados.'}
            </p>
          )}
          {effect.issues.added.length ? (
            <>
              <p>Pendências novas:</p>
              <ul className="diff-fields">
                {effect.issues.added.map((issue) => (
                  <li key={issue.key}>{issue.message}</li>
                ))}
              </ul>
            </>
          ) : null}
          {effect.issues.resolved.length ? (
            <>
              <p>Pendências resolvidas:</p>
              <ul className="diff-fields">
                {effect.issues.resolved.map((issue) => (
                  <li key={issue.key}>{issue.message}</li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
