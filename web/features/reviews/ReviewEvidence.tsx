import type { ReactNode } from 'react';
import { categoryLabel, validCategory } from '#src/domain/calendar/activities/categories.ts';
import { compactDate, compactRange } from '#src/domain/date-labels.ts';
import type { reviews } from '../../shared/convex/reviews.ts';
import { StatusBadge } from '../../components/ui/Feedback.tsx';
import { useDateLink, type WrittenDate } from './ReviewDateLink.tsx';

export type Criterion = Awaited<ReturnType<typeof reviews.get>>['criteria'][number];
type Evidence = Criterion['evidence'];
type CoverageRow = Extract<Evidence, { kind: 'coverage' }>['rows'][number];
type ReviewRecord = Criterion['candidates'][number];

/**
 * Above this many activity lines, only those that ask for attention stay open; the others, all with
 * dates, read behind one summary. Linked dates are the evidence: below it, nothing collapses.
 */
const openActivities = 8;

const applicabilityLabels: Record<CoverageRow['applicability'], string> = {
  required: 'Obrigatória',
  optional: 'Opcional',
  unconfigured: 'Aplicação a confirmar',
};
const datesStateLabels = {
  scope: 'Aplicabilidade a conferir: identifique o escopo e a norma própria, quando houver.',
  empty: 'Nenhum período cadastrado.',
} as const;

const listFormat = new Intl.ListFormat('pt-BR');
const comparable = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s\-–—]+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * The dates of one line, in one cell, each a chip. The words that join them ("4 jan, 8 fev e 3
 * mar") stay for who reads the text, out of sight: the chips part the dates. Beside the calendar,
 * a chip is the way to its date there.
 */
function DateCell({
  dates,
  calendarYear,
}: {
  dates: readonly WrittenDate[];
  calendarYear: number;
}) {
  const link = useDateLink();
  let at = 0;
  // Each date keeps together; on a narrow panel, the list breaks between dates.
  return (
    <span className="review-line__dates">
      {listFormat
        .formatToParts(dates.map((date) => compactRange(date, calendarYear)))
        .map((part, index) => {
          if (part.type !== 'element')
            return (
              <span key={index} className="visually-hidden">
                {part.value}
              </span>
            );
          const show = link?.(dates[at++]!);
          return show ? (
            <button
              key={index}
              type="button"
              className="review-line__date"
              aria-label={`Ver ${part.value} no calendário`}
              onClick={show}
            >
              {part.value}
            </button>
          ) : (
            <span key={index} className="review-line__date">
              {part.value}
            </span>
          );
        })}
    </span>
  );
}

/**
 * One line of evidence: what it is on the left, its dates on the right, and below them what the
 * reviewer should know about it. The grid keeps the dates in one column down the panel.
 */
function Line({
  label,
  dates,
  children,
  className,
}: {
  label: ReactNode;
  dates: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <li className={['review-line', className].filter(Boolean).join(' ')}>
      <span className="review-line__label">{label}</span>
      {dates}
      {children ? <span className="review-line__notes">{children}</span> : null}
    </li>
  );
}

const adjusted = (record: { baseStart?: string }, calendarYear: number) =>
  record.baseStart
    ? `Ajustada pelo campus; institucional: ${compactDate(record.baseStart, calendarYear)}`
    : null;

/** A coverage row once per situation, naming every offer that shares it. */
type ActivityLine = CoverageRow & { offers: string[]; messages: string[] };

/**
 * One line per activity and shared situation. Offers in the same situation read together, and an
 * optional activity with nothing registered and nothing wrong has nothing to assess.
 */
function activityLines(rows: readonly CoverageRow[]) {
  const lines = new Map<string, ActivityLine>();
  for (const row of rows) {
    const messages = [...new Set([...row.issues, ...row.warnings])];
    if (row.applicability === 'optional' && row.coverage === 'pending' && !messages.length)
      continue;
    const key = JSON.stringify([row.activity, row.coverage, messages, row.dates]);
    const line = lines.get(key);
    if (line) line.offers.push(row.offer);
    else lines.set(key, { ...row, offers: [row.offer], messages });
  }
  return [...lines.values()];
}

const asksAttention = (line: ActivityLine) => !line.dates.length || !!line.messages.length;

/** Items by the offers they reach, the groups reaching more offers first. */
function byOffers<T extends { offers: string[] }>(items: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = JSON.stringify(item.offers);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].toSorted((a, b) => b[0]!.offers.length - a[0]!.offers.length);
}

/**
 * The groups under the name of the offers they reach, when `named`. A calendar with a single offer
 * has no offers to name.
 */
function OfferGroups<T extends { offers: string[] }>({
  groups,
  named,
  render,
}: {
  groups: readonly (readonly T[])[];
  named: boolean;
  render: (items: readonly T[]) => ReactNode;
}) {
  return groups.map((group) => (
    <div key={JSON.stringify(group[0]!.offers)} className="review-item__offer-group">
      {named && group[0]!.offers.length ? (
        <p className="review-item__offer-label">{listFormat.format(group[0]!.offers)}</p>
      ) : null}
      {render(group)}
    </div>
  ));
}

function ActivityLineItem({
  line,
  calendarYear,
  alone,
}: {
  line: ActivityLine;
  calendarYear: number;
  /** The only line of its title: the title heads it, with the slot beside. */
  alone?: boolean;
}) {
  // A date keeps its own name only when it says more than the activity; dates of several names
  // say each its own, beside its date.
  const names = new Set(line.dates.map((date) => date.name));
  const named =
    names.size > 1
      ? line.dates.map((date) => `${compactRange(date, calendarYear)} · ${date.name}`)
      : [...names].filter((name) => comparable(name) !== comparable(line.activity));
  const notes = [
    ...named.map((name, index) => (
      <span key={`name:${index}`} className="review-line__name">
        {name}
      </span>
    )),
    ...line.messages.map((message) => (
      <span key={message} className="review-evidence__issue">
        {message}
      </span>
    )),
  ];
  return (
    <Line
      label={!line.slot ? line.title : alone ? `${line.title} — ${line.slot}` : line.slot}
      dates={
        line.dates.length ? (
          <DateCell dates={line.dates} calendarYear={calendarYear} />
        ) : (
          <span className="review-line__dates review-evidence__issue">sem data</span>
        )
      }
      className={line.slot && !alone ? 'review-line--slot' : undefined}
    >
      {notes.length ? notes : null}
    </Line>
  );
}

/** The activities of one offer group, those of one title under it, one line per slot. */
function ActivityList({
  lines,
  calendarYear,
}: {
  lines: readonly ActivityLine[];
  calendarYear: number;
}) {
  const byTitle = new Map<string, ActivityLine[]>();
  for (const line of lines) byTitle.set(line.title, [...(byTitle.get(line.title) ?? []), line]);
  return (
    <ul className="review-lines">
      {[...byTitle].map(([title, group]) =>
        group.length === 1 || group.every((line) => !line.slot) ? (
          group.map((line, index) => (
            <ActivityLineItem
              key={`${line.activity}:${index}`}
              line={line}
              calendarYear={calendarYear}
              alone={group.length === 1}
            />
          ))
        ) : (
          <li key={title} className="review-lines__activity">
            <p className="review-lines__title">{title}</p>
            <ul className="review-lines">
              {group.map((line, index) => (
                <ActivityLineItem
                  key={`${line.activity}:${index}`}
                  line={line}
                  calendarYear={calendarYear}
                />
              ))}
            </ul>
          </li>
        ),
      )}
    </ul>
  );
}

/**
 * The activities by the offers they reach. With one group, no name: the rule already says whom it
 * asks. `named` comes from the whole list, so a part of it still says whose lines it shows.
 */
function Activities({
  lines,
  named,
  calendarYear,
}: {
  lines: readonly ActivityLine[];
  named: boolean;
  calendarYear: number;
}) {
  return (
    <OfferGroups
      groups={byOffers(lines)}
      named={named}
      render={(group) => <ActivityList lines={group} calendarYear={calendarYear} />}
    />
  );
}

/** The count is of lines, one per activity and stage, cycle or semester: “itens”, not activities. */
const restSummary = (count: number, others: boolean) =>
  count === 1
    ? `Ver ${others ? 'o outro item' : 'o item'}, com data registrada`
    : others
      ? `Ver os outros ${count} itens, com data registrada`
      : `Ver os ${count} itens, todos com data registrada`;

/**
 * The activities linked to the criterion, each with its dates. A long list keeps open what asks for
 * attention, with no date or with a warning, and the rest, all dated, behind a count.
 */
function CoverageList({
  rows,
  calendarYear,
}: {
  rows: readonly CoverageRow[];
  calendarYear: number;
}) {
  const lines = activityLines(rows);
  if (!lines.length)
    return (
      <p className="review-evidence__muted">Nenhuma data vinculada às atividades opcionais.</p>
    );
  const named = byOffers(lines).length > 1;
  if (lines.length <= openActivities)
    return <Activities lines={lines} named={named} calendarYear={calendarYear} />;
  const attention = lines.filter(asksAttention);
  const rest = lines.filter((line) => !asksAttention(line));
  return (
    <>
      {attention.length ? (
        <Activities lines={attention} named={named} calendarYear={calendarYear} />
      ) : null}
      {rest.length ? (
        <details className="review-item__coverage-all">
          <summary>{restSummary(rest.length, attention.length > 0)}</summary>
          <Activities lines={rest} named={named} calendarYear={calendarYear} />
        </details>
      ) : null}
    </>
  );
}

/** What the norm asks of each offer: it reads with the rule, apart from the records. */
export function RuleScope({ scope }: { scope: Criterion['scope'] }) {
  if (!scope.length) return null;
  return (
    <ul className="review-item__scope">
      {scope.map((group) => (
        <li key={`${group.applicability}:${group.offers.join()}`}>
          {applicabilityLabels[group.applicability]} para {listFormat.format(group.offers)}.
          {group.note ? <small> {group.note}</small> : null}
        </li>
      ))}
    </ul>
  );
}

function result({ minimum, met }: { minimum: number | null; met: boolean | null }) {
  if (minimum === null || met === null)
    return <span className="review-evidence__muted">Sem mínimo</span>;
  return (
    <span data-met={met}>
      {met ? 'Alcança' : 'Abaixo de'} {minimum}
    </span>
  );
}

/** What the system computed for the criterion: counts, periods or the activities and their dates. */
function Computed({ evidence, calendarYear }: { evidence: Evidence; calendarYear: number }) {
  switch (evidence.kind) {
    case 'counts':
      return (
        <>
          {evidence.provisional ? (
            <p className="review-evidence__issue">
              Contagem provisória: confirme a semana letiva no editor.
            </p>
          ) : null}
          {evidence.issue ? <p className="review-evidence__issue">{evidence.issue}</p> : null}
          <table className="review-evidence">
            <thead className="visually-hidden">
              <tr>
                <th scope="col">Oferta</th>
                <th scope="col">Dias letivos</th>
                <th scope="col">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {evidence.rows.map((row) => (
                <tr key={`${row.offer}:${row.period ?? ''}`}>
                  <th scope="row">
                    {row.offer}
                    {row.period ? ` · ${row.period}` : ''}
                  </th>
                  <td>{row.days} dias</td>
                  <td>{result(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    case 'dates':
      if (evidence.state in datesStateLabels)
        return (
          <p className="review-evidence__muted">
            {datesStateLabels[evidence.state as keyof typeof datesStateLabels]}
          </p>
        );
      return (
        <>
          <ul className="review-lines">
            {evidence.rows.map((row) => (
              <Line
                key={row.label}
                label={row.label}
                dates={<DateCell dates={[row]} calendarYear={calendarYear} />}
              />
            ))}
          </ul>
          {evidence.state === 'compared' ? (
            <p data-met={evidence.withinWindow === true}>
              {evidence.withinWindow ? 'Dentro do período da norma.' : 'Fora do período da norma.'}
            </p>
          ) : null}
        </>
      );
    case 'coverage':
      return <CoverageList rows={evidence.rows} calendarYear={calendarYear} />;
    case 'saturdays':
      if (!evidence.rows.length)
        return <p className="review-evidence__muted">Nenhum sábado letivo cadastrado.</p>;
      return (
        <OfferGroups
          groups={byOffers(evidence.rows)}
          named
          render={(group) => (
            <ul className="review-lines">
              {group.map((row, index) => (
                <Line
                  key={`${row.start}:${row.end}:${row.name}:${index}`}
                  label={row.name}
                  dates={<DateCell dates={[row]} calendarYear={calendarYear} />}
                />
              ))}
            </ul>
          )}
        />
      );
    case 'unavailable':
      return (
        <p className="review-evidence__issue">
          <strong>Contagem automática indisponível.</strong>{' '}
          {evidence.reason.replace(/[.!?]+\s*$/, '')}. Confira os documentos para avaliar este
          critério.
        </p>
      );
    case 'documental':
      return (
        <p className="review-evidence__muted">Não verificado pelo sistema: confira no processo.</p>
      );
    case 'search':
      return null;
  }
}

const originLabels = { campus: 'do campus', base: 'institucional' } as const;

/** Category label for a candidate line, omitted when it merely repeats the event's own name. */
function recordCategory(record: ReviewRecord) {
  if (!record.category || !validCategory(record.category)) return null;
  const label = categoryLabel({ category: record.category }).replace(
    /\s*\(sem cor específica\)$/,
    '',
  );
  return comparable(record.name) === comparable(label) ? null : label;
}

/**
 * Dates by the offers they reach, then one line per name: a deadline repeated in each cycle reads
 * as one line with its dates. A date the campus moved keeps its own line, beside the base date.
 * Lines follow the date of their first record.
 */
function recordGroups(records: readonly ReviewRecord[]) {
  const lines = new Map<string, ReviewRecord[]>();
  for (const record of records) {
    const key = record.baseStart
      ? record.id
      : JSON.stringify([record.offers, record.name, record.origin, record.category ?? '']);
    lines.set(key, [...(lines.get(key) ?? []), record]);
  }
  return byOffers([...lines.values()].map((line) => ({ offers: line[0]!.offers, records: line })));
}

/**
 * Dates found outside the links, each tagged with who set it: what the campus set or moved asks
 * for judgment; what the base set, unchanged, only shows that the base is there. Internal dates
 * carry their badge instead.
 */
function RecordList({
  records,
  calendarYear,
  internal,
}: {
  records: readonly ReviewRecord[];
  calendarYear: number;
  internal?: boolean;
}) {
  return (
    // A date found by name may reach only some offers: nothing else says which, so they are named.
    <OfferGroups
      groups={recordGroups(records)}
      named
      render={(group) => (
        <ul className="review-lines">
          {group.map(({ records: [first, ...rest] }) => {
            const category = internal ? null : recordCategory(first!);
            return (
              <Line
                key={first!.id}
                label={first!.name}
                dates={
                  <DateCell
                    dates={[first!, ...rest].map(({ start, end, name }) => ({
                      start,
                      end,
                      name,
                      internal: !!internal,
                    }))}
                    calendarYear={calendarYear}
                  />
                }
              >
                {internal ? (
                  <StatusBadge data-internal-badge>Interna</StatusBadge>
                ) : (
                  <span className="review-line__meta">
                    {category ? (
                      <span className="review-line__category" data-category-tag={first!.category}>
                        {category}
                      </span>
                    ) : null}
                    <span className="review-line__origin" data-origin-tag={first!.origin}>
                      {adjusted(first!, calendarYear) ?? originLabels[first!.origin]}
                    </span>
                  </span>
                )}
              </Line>
            );
          })}
        </ul>
      )}
    />
  );
}

/** What the calendar has for a criterion: computed data, related records and internal dates. */
export default function ReviewEvidence({
  criterion,
  calendarYear,
}: {
  criterion: Criterion;
  calendarYear: number;
}) {
  const { candidates, internalDates, evidence } = criterion;
  // Without links, the dates found by name are all the calendar shows for the criterion; beside
  // links, they are a second look, opened by itself when a required activity has no date.
  const related = evidence.kind === 'search';
  const missing =
    evidence.kind === 'coverage' &&
    evidence.rows.some((row) => row.applicability === 'required' && !row.dates.length);
  return (
    <>
      <Computed evidence={evidence} calendarYear={calendarYear} />
      {related && candidates.length ? (
        <div className="review-item__records" data-records="related">
          <RecordList records={candidates} calendarYear={calendarYear} />
          <p className="review-evidence__muted">
            Localizadas pelo nome e pela categoria; confira se correspondem ao que a regra exige.
          </p>
        </div>
      ) : related ? (
        <p className="review-evidence__muted">
          Nenhuma data relacionada no calendário. Isso não comprova ausência no processo.
        </p>
      ) : candidates.length ? (
        <details className="review-item__records" data-records="other" open={missing}>
          <summary>Outras datas que podem atender ({candidates.length})</summary>
          <p className="review-evidence__muted">
            Não vinculadas a esta exigência; confira se servem.
          </p>
          <RecordList records={candidates} calendarYear={calendarYear} />
        </details>
      ) : null}
      {internalDates.length ? (
        <details className="review-item__records" data-internal-dates={criterion.id}>
          <summary>Datas internas do campus, só para consulta ({internalDates.length})</summary>
          <p className="review-evidence__muted">
            Datas de organização interna (art. 18) ficam fora do calendário oficial e não comprovam
            o critério.
          </p>
          <RecordList records={internalDates} calendarYear={calendarYear} internal />
        </details>
      ) : null}
    </>
  );
}
