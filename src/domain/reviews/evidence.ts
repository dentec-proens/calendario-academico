/** What the system found for each review criterion, as data for the interface to present. */
import { modalityLabels, termLabels } from '../calendar/config.ts';
import { keptForOldLinks } from '../calendar/normalization/retired-activities.ts';
import {
  isLocalDate,
  type CalendarEvent,
  type CalendarPeriod,
  type TeachingState,
} from '../calendar/model.ts';
import { calendarOffers, labelFor, offerFor, stageCycle } from '../calendar/offers.ts';
import { parseDate } from '../civil-date.ts';
import { automaticEventSource } from '../calendar/counting/core.ts';
import { isInternalDate } from '../calendar/internal-dates.ts';
import { evaluatePlan, type ActivityEvaluation } from '../calendar/activities/plan-evaluation.ts';
import { coincidentDays, vacationDates, vacationDays } from '../calendar/activities/vacations.ts';
import { organizationForOffer, periodsForOffer } from '../calendar/organization/periods.ts';
import type { CalendarPolicy } from '../policies/contract.ts';
import type { evaluateCalendar } from '../calendar/counting/evaluation.ts';
import type { ReviewCriterion } from './criterion.ts';

type Applicability = ActivityEvaluation['applicability'];
export type ReviewSuggestion = 'ATENDIDO' | 'NAO_ATENDIDO' | 'NAO_APLICAVEL';

export type ReviewEvidence =
  | {
      kind: 'counts';
      provisional: boolean;
      /** A problem of the count as a whole, such as a semester offer without two semesters. */
      issue?: string;
      rows: {
        offer: string;
        period?: string;
        days: number;
        /** `null`: the norm sets no minimum for this offer, so the row has no result. */
        minimum: number | null;
        met: boolean | null;
      }[];
    }
  | {
      kind: 'dates';
      /** Why the dates were or were not compared with the norm. */
      state: 'compared' | 'scope' | 'empty' | 'listed';
      withinWindow?: boolean;
      rows: { label: string; start: string; end: string }[];
    }
  | {
      kind: 'coverage';
      rows: {
        offer: string;
        activity: string;
        /** The activity without its slot, shared by the rows of each stage, cycle or semester. */
        title: string;
        /** The stage, cycle or semester of the row; `null` for an activity asked once a year. */
        slot: string | null;
        /** The linked dates that may be presented as evidence for this offer, by date. */
        dates: CoverageDate[];
        applicability: Applicability;
        coverage: ActivityEvaluation['coverage'];
        issues: string[];
        warnings: string[];
      }[];
    }
  | {
      kind: 'saturdays';
      rows: {
        name: string;
        start: string;
        end: string;
        /** The offers the date reaches, by name; empty in a calendar with a single offer. */
        offers: string[];
      }[];
    }
  /** The records found by name and category, listed in `candidates`. */
  | { kind: 'search' }
  /** Nothing to compute: the reviewer checks the process. */
  | { kind: 'documental' }
  | { kind: 'unavailable'; reason: string };

/** The date fields a record needs; candidates carry only what the reviewer sees. */
type SearchableEvent = Pick<CalendarEvent, 'id' | 'name' | 'start' | 'end' | 'offers'> &
  Parameters<typeof automaticEventSource>[0] & {
    category?: string;
    internal?: true;
    originalStart?: string;
  };

const normalize = (s: string) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * `origin` says who set the date: the institutional base or the campus. `baseStart` is the base
 * date of an institutional date the campus moved (an observance), so the adjustment never reads
 * as the base itself.
 */
const reviewCandidate = (e: SearchableEvent) => ({
  id: e.id,
  name: e.name,
  start: e.start,
  end: e.end,
  evidence: automaticEventSource(e) ?? '',
  origin: e.institutional === true ? ('base' as const) : ('campus' as const),
  ...(e.category ? { category: e.category } : {}),
  ...(e.institutional === true && e.originalStart && e.originalStart !== e.start
    ? { baseStart: e.originalStart }
    : {}),
  offerIds: e.offers,
});

/**
 * A date as it reads on an activity's line: the activity already says the offers and the source,
 * and only a date of the calendar itself links to an activity, so none is institutional.
 */
type CoverageDate = Pick<CalendarEvent, 'name' | 'start' | 'end'>;

/** Chronological, so the reviewer can follow the list against the norm, which goes by date. */
const byDate = <T extends { start: string; end: string }>(records: readonly T[]) =>
  records.toSorted((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

/**
 * One record per date, naming the offers it reaches. A campus often registers the same date once
 * per offer; without the offers, the list would read as the same date repeated. A calendar with a
 * single offer has nothing to tell apart, so its records name none.
 */
function acrossOffers(
  state: TeachingState,
  records: readonly ReturnType<typeof reviewCandidate>[],
) {
  const order = calendarOffers(state).map((offer) => offer.id);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const merged = new Map<string, { record: (typeof records)[number]; offerIds: Set<string> }>();
  for (const record of records) {
    const { id: _id, offerIds: _offers, ...content } = record;
    const key = JSON.stringify(content);
    const line = merged.get(key) ?? { record, offerIds: new Set<string>() };
    for (const id of record.offerIds) line.offerIds.add(id);
    merged.set(key, line);
  }
  return [...merged.values()].map(({ record: { offerIds: _offers, ...record }, offerIds }) => ({
    ...record,
    offers:
      order.length > 1
        ? [...offerIds].toSorted((a, b) => rank(a) - rank(b)).map((id) => labelFor(state, id))
        : [],
  }));
}

export interface EvidenceContext {
  state: TeachingState;
  /** The dates of the calendar itself, without the institutional base. */
  localEvents: readonly CalendarEvent[];
  policy: CalendarPolicy;
  /** The count, even when provisional; `null` when it could not be made. */
  result: ReturnType<typeof evaluateCalendar> | null;
  provisional: boolean;
  unavailableReason: string;
  scopeConfirmed: boolean;
  /** Offers the norm governs, and the regime they share. */
  normativeOfferIds: readonly string[];
  normativeRegime: string | null;
  /** Periods the window of the norm applies to. */
  windowPeriods: readonly CalendarPeriod[];
}

/** A limit of a period of the calendar: a day the calendar marks without a date of its own. */
export interface PeriodLimit {
  period: string;
  side: 'start' | 'end';
}

/**
 * The dates a criterion reads, for the calendar beside the list. Evidence is what the criterion
 * shows as registered; a hint was only found by name; an internal date (art. 18) is never either.
 */
export interface CriterionDates {
  evidence: readonly string[];
  hints: readonly string[];
  internal: readonly string[];
  limits: readonly PeriodLimit[];
}

/** What a criterion measured by the system adds to what any criterion has. */
interface Measured {
  evidence: ReviewEvidence;
  /** The dates and the limits of periods the measure read, by identifier. */
  dates?: readonly string[];
  limits?: readonly PeriodLimit[];
  suggestion?: ReviewSuggestion;
  finding?: string;
  toCheck?: string[];
}

const countEntries = ({ result }: EvidenceContext) =>
  result ? Object.entries(result.byOffer) : [];

function annual(context: EvidenceContext): Measured {
  const { result, provisional, state, policy } = context;
  if (!result) return { evidence: { kind: 'unavailable', reason: context.unavailableReason } };
  const entries = countEntries(context);
  const normative = entries.filter(([id]) => context.normativeOfferIds.includes(id));
  const measured: Measured = {
    evidence: {
      kind: 'counts',
      provisional,
      rows: entries.map(([id, count]) => {
        const minimum = count.checks.find((check) => check.scope === 'annual')?.expected ?? null;
        return {
          offer: labelFor(state, id),
          days: count.total,
          minimum,
          met: minimum === null ? null : count.total >= minimum,
        };
      }),
    },
  };
  if (provisional || !normative.length) return measured;
  const short = normative.some(([, count]) => count.total < policy.review.dayMinimums.annual);
  return {
    ...measured,
    finding: short ? 'CONTAGEM_INSUFICIENTE' : 'CONTAGEM_ALCANCADA',
    ...(short ? { suggestion: 'NAO_ATENDIDO' as const } : {}),
  };
}

/** A period by its cycle, which is how the calendar's own periods are told apart. */
export const periodLabel = (period: CalendarPeriod) =>
  period.association.status === 'defined' && period.association.term
    ? termLabels[period.association.term]
    : period.name || period.id;

function semester(context: EvidenceContext): Measured {
  const { result, provisional, state, policy, normativeRegime } = context;
  const annualRegime = normativeRegime === 'anual';
  const toCheck = annualRegime
    ? ['Regime anual: confira a aplicabilidade do mínimo semestral.']
    : [];
  const entries = countEntries(context);
  const semestral = (id: string) => organizationForOffer(state, id) === 'semestral';
  const wrongPeriods = entries.filter(
    ([id]) =>
      context.normativeOfferIds.includes(id) &&
      semestral(id) &&
      periodsForOffer(state, id).length !== 2,
  );
  const evidence: ReviewEvidence = result
    ? {
        kind: 'counts',
        provisional,
        ...(wrongPeriods.length
          ? {
              issue: `Oferta semestral sem exatamente dois semestres: ${wrongPeriods
                .map(([id]) => labelFor(state, id))
                .join(', ')}.`,
            }
          : {}),
        rows: entries.flatMap(([id, count]) => {
          const offer = offerFor(state, id);
          const minimum =
            offer && semestral(id)
              ? (policy.countingMinimums(state, offer).semester?.days ?? null)
              : null;
          return periodsForOffer(state, id).map((period) => {
            const days = count.byPeriod[period.id] ?? 0;
            return {
              offer: labelFor(state, id),
              period: periodLabel(period),
              days,
              minimum,
              met: minimum === null ? null : days >= minimum,
            };
          });
        }),
      }
    : { kind: 'unavailable', reason: context.unavailableReason };
  if (annualRegime)
    return {
      evidence,
      toCheck,
      finding: 'APLICABILIDADE',
      suggestion: 'NAO_APLICAVEL' as const,
    };
  if (!result || provisional) return { evidence, toCheck };
  const normative = entries.filter(([id]) => context.normativeOfferIds.includes(id));
  const valid =
    normative.length > 0 &&
    normative.every(
      ([id, count]) =>
        !semestral(id) ||
        (periodsForOffer(state, id).length === 2 &&
          periodsForOffer(state, id).every(
            (period) => count.byPeriod[period.id] >= policy.review.dayMinimums.semester,
          )),
    );
  return {
    evidence,
    toCheck,
    finding: valid ? 'CONTAGEM_ALCANCADA' : 'CONTAGEM_INSUFICIENTE',
    suggestion: valid ? ('ATENDIDO' as const) : ('NAO_ATENDIDO' as const),
  };
}

function schoolYear(context: EvidenceContext): Measured {
  const { policy, state, scopeConfirmed, windowPeriods } = context;
  const window = policy.window(state);
  const starts = windowPeriods.map((period) => period.start).sort();
  const ends = windowPeriods.map((period) => period.end).sort();
  const first = starts[0];
  const last = ends.at(-1);
  const within =
    first !== undefined &&
    last !== undefined &&
    first >= (window?.start ?? '') &&
    first <= (window?.latestStart ?? '') &&
    last <= (window?.end ?? '');
  // Without a window, as with every offer outside the norm, there is nothing to compare.
  const compared = scopeConfirmed && !!window && first !== undefined && last !== undefined;
  const evidence: ReviewEvidence =
    !scopeConfirmed || !window
      ? { kind: 'dates', state: 'scope', rows: [] }
      : first === undefined || last === undefined
        ? { kind: 'dates', state: 'empty', rows: [] }
        : {
            kind: 'dates',
            state: 'compared',
            withinWindow: within,
            rows: [{ label: 'Ano letivo', start: first, end: last }],
          };
  // The school year goes from the first start to the last end, whichever periods have them.
  const limits: PeriodLimit[] = [
    ...windowPeriods
      .filter((period) => period.start === first)
      .map((period) => ({ period: period.id, side: 'start' as const })),
    ...windowPeriods
      .filter((period) => period.end === last)
      .map((period) => ({ period: period.id, side: 'end' as const })),
  ];
  return compared
    ? {
        evidence,
        limits,
        finding: 'DATAS_COMPARADAS',
        suggestion: within ? 'ATENDIDO' : 'NAO_ATENDIDO',
      }
    : { evidence };
}

/** Periods of several offers can share a name, so the row says whose period it is. */
const offersOfPeriod = (state: TeachingState, period: CalendarPeriod) =>
  period.association.status === 'defined'
    ? `${period.association.offers.map((id) => labelFor(state, id)).join(', ')} · ${periodLabel(period)}`
    : periodLabel(period);

const periods = ({ state }: EvidenceContext): Measured => ({
  evidence: state.periods.length
    ? {
        kind: 'dates',
        state: 'listed',
        rows: state.periods.map((period) => ({
          label: offersOfPeriod(state, period),
          start: period.start,
          end: period.end,
        })),
      }
    : { kind: 'dates', state: 'empty', rows: [] },
  limits: state.periods.flatMap((period) => [
    { period: period.id, side: 'start' as const },
    { period: period.id, side: 'end' as const },
  ]),
});

/**
 * The days of school vacations of each offer, only to ease the reading: the norm sets no number,
 * so the total never suggests a result.
 */
function schoolVacations({ state, localEvents }: EvidenceContext): Measured {
  const dates = vacationDates(localEvents, 'school');
  if (!dates.length) return { evidence: { kind: 'search' } };
  const totals = calendarOffers(state).map((offer) => ({
    offer: labelFor(state, offer.id),
    days: vacationDays(dates.filter((date) => date.offers.includes(offer.id))),
  }));
  const same = new Set(totals.map(({ days }) => days)).size === 1;
  return {
    evidence: { kind: 'search' },
    toCheck: [
      same
        ? `Total das férias escolares no ano: ${totals[0]?.days ?? 0} dias.`
        : `Total das férias escolares no ano: ${totals
            .map(({ offer, days }) => `${offer}, ${days} dias`)
            .join('; ')}.`,
    ],
  };
}

/** The total and the coincidence, computed so the reviewer does not add dates by hand. */
function teacherVacations({ state, localEvents }: EvidenceContext): Measured {
  const dates = vacationDates(localEvents, 'teacher');
  if (!dates.length) return { evidence: { kind: 'search' } };
  const coincidence = calendarOffers(state).map((offer) => ({
    offer: labelFor(state, offer.id),
    days: coincidentDays(localEvents, offer.id),
  }));
  const same = new Set(coincidence.map(({ days }) => days)).size === 1;
  return {
    evidence: { kind: 'search' },
    toCheck: [
      `Total das férias docentes no ano: ${vacationDays(dates)} dias.`,
      same
        ? `Coincidem com as férias escolares: ${coincidence[0]?.days ?? 0} dias (orientação; a parcial é válida).`
        : `Coincidem com as férias escolares (orientação; a parcial é válida): ${coincidence
            .map(({ offer, days }) => `${offer}, ${days} dias`)
            .join('; ')}.`,
    ],
  };
}

const DAY = 86_400_000;
const includesSaturday = (event: Pick<CalendarEvent, 'start' | 'end'>) => {
  const start = parseDate(event.start);
  const end = parseDate(event.end);
  if (end < start) return false;
  const daysToSaturday = 6 - new Date(start).getUTCDay();
  return (end - start) / DAY >= daysToSaturday;
};

/**
 * Every local inclusion covering a Saturday: the reviewer checks whether the described activity
 * constitutes a teaching day with effective participation of teachers and students (Arts. 5º and 13).
 */
function saturdays({ state, localEvents }: EvidenceContext): Measured {
  const included = localEvents.filter(
    (event) => !isInternalDate(event) && event.effect === 'include' && includesSaturday(event),
  );
  if (!included.length)
    return {
      evidence: { kind: 'saturdays', rows: [] },
      finding: 'APLICABILIDADE',
      suggestion: 'NAO_APLICAVEL',
    };
  const order = calendarOffers(state).map((offer) => offer.id);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const merged = new Map<
    string,
    { name: string; start: string; end: string; offerIds: Set<string> }
  >();
  for (const event of included) {
    const key = JSON.stringify([event.name, event.start, event.end]);
    const line = merged.get(key) ?? {
      name: event.name,
      start: event.start,
      end: event.end,
      offerIds: new Set<string>(),
    };
    for (const id of event.offers) line.offerIds.add(id);
    merged.set(key, line);
  }
  const rows = byDate(
    [...merged.values()].map(({ name, start, end, offerIds }) => ({
      name,
      start,
      end,
      offers:
        order.length > 1
          ? [...offerIds].toSorted((a, b) => rank(a) - rank(b)).map((id) => labelFor(state, id))
          : [],
    })),
  );
  return {
    evidence: { kind: 'saturdays', rows },
    dates: included.map((event) => event.id),
    finding: 'REGISTROS_LOCALIZADOS',
    toCheck: [
      'Confira se a descrição de cada sábado indica atividade letiva com efetiva participação de professores e estudantes.',
    ],
  };
}

/**
 * The criteria the system measures, by the identifiers every review policy declares. Those
 * identifiers are already stable: saved reviews and activity rules refer to them.
 */
export const measuredCriteria: Readonly<Record<string, (context: EvidenceContext) => Measured>> = {
  annual,
  semester,
  window: schoolYear,
  saturdays,
  I: periods,
  III: schoolVacations,
  IV: teacherVacations,
};

/**
 * The activity's title and slot, from its link, never from its name: the rows of one activity read
 * under its title, one line per stage, cycle or semester.
 */
function activityParts(policy: CalendarPolicy, row: ActivityEvaluation) {
  const ref = row.requirement.activity;
  const title =
    policy.catalogue.find((rule) => rule.id === ref.activityId)?.title ?? row.requirement.name;
  if ('position' in ref) {
    const { number, term } = ref.position;
    const cycle = stageCycle(row.offer);
    return {
      title: cycle ? `${title} — ${cycle}` : title,
      slot: `${number}ª etapa${term === 'annual' ? '' : ` do ${termLabels[term]}`}`,
    };
  }
  if ('semester' in ref) return { title, slot: termLabels[ref.semester] };
  if ('term' in ref) return { title, slot: termLabels[ref.term] };
  return { title: row.requirement.name, slot: null };
}

const coverageRow = (policy: CalendarPolicy, state: TeachingState, row: ActivityEvaluation) => ({
  offer: labelFor(state, row.offerId),
  activity: row.requirement.name,
  ...activityParts(policy, row),
  dates: byDate(row.evidence.map(({ name, start, end }): CoverageDate => ({ name, start, end }))),
  applicability: row.applicability,
  coverage: row.coverage,
  issues: row.issues.map((item) => item.detail),
  warnings: row.warnings.map((item) => item.detail),
});

/**
 * What the norm asks of each offer under a criterion. An offer is required when the criterion asks
 * any of its activities of it, and optional only when all of them are; the activity rows on the
 * other side say which. It belongs to the rule, not to the records.
 */
function scopeOf(
  policy: CalendarPolicy,
  state: TeachingState,
  linked: readonly ActivityEvaluation[],
) {
  const byOffer = new Map<
    string,
    { applicability: Set<Applicability>; notes: Set<string | null> }
  >();
  for (const row of linked) {
    const offer = byOffer.get(row.offerId) ?? { applicability: new Set(), notes: new Set() };
    offer.applicability.add(row.applicability);
    if (row.applicability === 'optional')
      offer.notes.add(policy.applicabilityNote?.(row.requirement, row.offer) || null);
    byOffer.set(row.offerId, offer);
  }
  const order: Applicability[] = ['required', 'unconfigured', 'optional'];
  const groups = new Map<
    string,
    { applicability: Applicability; offers: string[]; note: string | null }
  >();
  for (const [offerId, offer] of byOffer) {
    const applicability = order.find((value) => offer.applicability.has(value))!;
    // A reason shared by every optional activity of the offer; several reasons read on each row.
    const note =
      applicability === 'optional' && offer.notes.size === 1 ? [...offer.notes][0]! : null;
    const key = JSON.stringify([applicability, note]);
    const group = groups.get(key) ?? { applicability, offers: [], note };
    group.offers.push(labelFor(state, offerId));
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => order.indexOf(a.applicability) - order.indexOf(b.applicability),
  );
}

/**
 * What the human review confirms, once. A note that holds for only some offers says which: without
 * them, a deadline moved for one offer would read as moved for all.
 */
function reviewNotesOf(state: TeachingState, linked: readonly ActivityEvaluation[]) {
  const offersOf = new Map<string, Set<string>>();
  for (const row of linked)
    for (const { detail: note } of row.reviewNotes)
      offersOf.set(note, (offersOf.get(note) ?? new Set()).add(row.offerId));
  const all = new Set(linked.map((row) => row.offerId));
  return [...offersOf].map(([note, offers]) =>
    offers.size === all.size
      ? note
      : `${[...offers].map((id) => labelFor(state, id)).join(', ')}: ${note}`,
  );
}

/**
 * The kinds of offer a criterion addresses, when each of its activities names them (`offerKinds`);
 * `undefined` when some activity addresses every offer.
 */
function addressedKinds(policy: CalendarPolicy, criterionId: string) {
  const rules = policy.catalogue.filter((rule) => rule.criterion === criterionId);
  if (!rules.length || rules.some((rule) => !rule.offerKinds)) return undefined;
  return [...new Set(rules.flatMap((rule) => rule.offerKinds!))];
}

/**
 * A criterion whose activities address no offer of the calendar (art. 11, VII, in a calendar of
 * integrated offers only) suggests “não se aplica”; the reviewer still confirms it.
 */
function unaddressed(context: EvidenceContext, criterionId: string): Measured | undefined {
  const kinds = addressedKinds(context.policy, criterionId);
  if (!kinds || calendarOffers(context.state).some((offer) => kinds.includes(offer.kind)))
    return undefined;
  const names = kinds.map((kind) => modalityLabels[kind]!.toLowerCase());
  return {
    evidence: { kind: 'search' },
    finding: 'APLICABILIDADE',
    suggestion: 'NAO_APLICAVEL',
    toCheck: [
      `O critério se aplica só a ofertas de ${names.join(' e ')}; o calendário não tem nenhuma.`,
    ],
  };
}

/** Everything the reviewer sees about one criterion, apart from the assessment itself. */
export function criterionSupport(
  criterion: ReviewCriterion,
  context: EvidenceContext,
  events: readonly SearchableEvent[],
  coverage: readonly ActivityEvaluation[],
) {
  const { policy, state } = context;
  const matches = criterion.pattern
    ? events.filter(
        (event) =>
          new RegExp(criterion.pattern!).test(
            normalize(event.name + ' ' + (event.category || '')),
          ) && !policy.review.excludeFromSearch?.(criterion.id, event),
      )
    : [];
  // Internal dates (art. 18) are never evidence: listed apart, for consultation only.
  const internalDates = byDate(
    acrossOffers(state, matches.filter(isInternalDate).map(reviewCandidate)),
  );
  const found = matches.filter((event) => !isInternalDate(event)).map(reviewCandidate);
  const measured = measuredCriteria[criterion.id]?.(context) ?? unaddressed(context, criterion.id);
  let evidence: ReviewEvidence =
    measured?.evidence ?? (criterion.pattern ? { kind: 'search' } : { kind: 'documental' });
  // A row kept for old links (merged or retired) is evidence only while a link still points to it.
  const linked = coverage.filter(
    (row) =>
      row.requirement.reviewCriterionId === criterion.id &&
      !(keptForOldLinks(row.requirement) && !row.events.length),
  );
  if (linked.length)
    evidence = { kind: 'coverage', rows: linked.map((row) => coverageRow(policy, state, row)) };
  // A name is only a hint: a record found by it stays apart from the dates linked to the activity.
  // A date that already counts for an activity, of this criterion or another, is no hint either: a
  // deadline of the teaching plan is evidence of art. 11, XII, never an event of art. 11, XVII.
  const counted = new Set(
    coverage
      .filter((row) => row.requirement.reviewCriterionId)
      .flatMap((row) => row.evidence.map((event) => event.id)),
  );
  const hints = found.filter((record) => !counted.has(record.id));
  const candidates = byDate(acrossOffers(state, hints));
  // Told by identifier, before the records of each offer merge into one line: the calendar marks
  // the dates these lists show and the limits of the periods a measure read.
  const dates: CriterionDates = {
    evidence: [
      ...(measured?.dates ?? []),
      ...linked.flatMap((row) => row.evidence.map((event) => event.id)),
    ],
    hints: hints.map((record) => record.id),
    internal: matches.filter(isInternalDate).map((event) => event.id),
    limits: measured?.limits ?? [],
  };
  const notes = (policy.review.notes?.[criterion.id] ?? []).map((note) => note.text);
  const finding =
    measured?.finding ??
    (linked.some((row) => row.evidence.length) || candidates.length
      ? 'REGISTROS_LOCALIZADOS'
      : criterion.pattern
        ? 'NAO_LOCALIZADO'
        : 'CONFERENCIA_NECESSARIA');
  return {
    evidence,
    scope: scopeOf(policy, state, linked),
    candidates,
    internalDates,
    toCheck: [
      ...new Set([...notes, ...(measured?.toCheck ?? []), ...reviewNotesOf(state, linked)]),
    ],
    suggestion: context.scopeConfirmed ? (measured?.suggestion ?? null) : null,
    finding,
    dates,
  };
}

/** The dated rows of the plan the coverage evidence reads. */
export const coverageRows = (state: TeachingState, projected: Parameters<typeof evaluatePlan>[1]) =>
  evaluatePlan({ ...state, events: projected!.filter(isLocalDate) }, projected).rows;
