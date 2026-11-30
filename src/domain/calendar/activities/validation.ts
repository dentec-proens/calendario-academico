import type { AcademicTerm } from '../config.ts';
import type { ActivityState, AssessmentSettings, CalendarEvent, CalendarPeriod } from '../model.ts';
import { parseDate } from '../../civil-date.ts';
import { longDate } from '../../date-labels.ts';
import { offerFor } from '../offers.ts';
import { isAssessmentStage, sameActivity } from './activity-ref.ts';
import { assessmentIntervalIssue } from './assessment-intervals.ts';
import { policyFor } from '../../policies/registry.ts';
import { periodsForOffer } from '../organization/periods.ts';
import { DomainError } from '../../errors.ts';
export function temporalPosition(
  state: Pick<ActivityState, 'year'>,
  event: Pick<CalendarEvent, 'start' | 'end'>,
) {
  const start = parseDate(event.start),
    end = parseDate(event.end);
  if (start > end) throw new DomainError('O término não pode ser anterior ao início.');
  const first = `${state.year}-01-01`,
    last = `${state.year}-12-31`;
  if (event.end > last) return event.start > last ? 'future' : 'future-crossing';
  return event.start > last
    ? 'future'
    : event.start < first
      ? event.end < first
        ? 'prior'
        : 'crossing'
      : 'current';
}
/**
 * Structural validation is shared by command/import/backend. It does not certify normative
 * coverage. Saving paths follow the link rule (`links.ts`): the stage interval is checked only on
 * edited dates, and a link kept without a generated activity is not re-evaluated.
 */
export function validateActivityRecord(
  state: AssessmentSettings & { year: number; periods?: CalendarPeriod[] },
  event: CalendarEvent,
  options: { stageInterval?: boolean; keptWithoutActivity?: boolean } = {},
) {
  const position = temporalPosition(state, event);
  if (!['include', 'exclude', 'note'].includes(event.effect))
    throw new DomainError('Efeito inválido.');
  if (position === 'future' || position === 'future-crossing')
    throw new DomainError(
      'A ocorrência não pode ser inteiramente futura nem terminar depois do ano do calendário.',
    );
  const outOfYear = position !== 'current';
  if (outOfYear) {
    if (event.effect !== 'note')
      throw new DomainError(
        'Referências e ocorrências fora do ano são informativas, sem efeito letivo.',
      );
    if (event.hours !== undefined || event.assessmentAutoStart || /^saturday/.test(event.id))
      throw new DomainError(
        'Referência anterior não comprova horas, férias, sábados ou etapas atuais.',
      );
    const requirement = event.activity
      ? policyFor(state.year)
          .requirements(state)
          .find((r) => sameActivity(r.activity, event.activity))
      : undefined;
    if (event.activity && !options.keptWithoutActivity && !requirement?.acceptsPriorReference)
      throw new DomainError('Esta atividade não aceita referência anterior ou datas fora do ano.');
  }
  if (isAssessmentStage(event.activity) && state.periods && options.stageInterval !== false) {
    const modality = event.activity.offerId;
    const offer = offerFor(state, modality);
    if (!offer) throw new DomainError('A oferta da etapa de avaliação não pertence ao calendário.');
    const issue = assessmentIntervalIssue(
      periodsForOffer({ ...state, periods: state.periods }, modality),
      event.start,
      event.end,
    );
    if (issue) throw new DomainError(issue);
  }
  if (event.effect === 'include' && state.periods) {
    const scope = event.offers;
    for (let time = parseDate(event.start); time <= parseDate(event.end); time += 86400000) {
      const date = new Date(time).toISOString().slice(0, 10);
      if (
        scope.some(
          (modality) =>
            !periodsForOffer({ ...state, periods: state.periods ?? [] }, modality).some(
              (period) => period.start <= date && period.end >= date,
            ),
        )
      )
        throw new DomainError(
          'O dia letivo acrescentado precisa estar dentro de um período letivo da oferta.',
        );
    }
  }
}

/**
 * Where a cycle (`term`) of an offer starts: the period of that offer and cycle that starts first.
 * Undefined while the offer has no period in the cycle, which the period checks report.
 */
export function cycleStart(
  state: AssessmentSettings & { periods: CalendarPeriod[] },
  offerId: string,
  term: AcademicTerm,
): CalendarPeriod | undefined {
  return periodsForOffer(state, offerId)
    .filter((period) => period.association.term === term)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
}

/** The two ways out of a late notice, said with each one. */
export const nextYearNotice =
  'Se o edital é de outro ciclo, vincule a data a ele; um edital para o ingresso do ano seguinte vai no calendário daquele ano, onde pode ter data deste ano.';

export interface PeriodStartIssue {
  offerId: string;
  period: CalendarPeriod;
  message: string;
}

/**
 * Art. 11, VIII: offers whose cycle has started by the end of a date that must come before it
 * (`beforePeriodStart`). The conferral refuses the date for those offers (`admission-before-period`);
 * the form says it while the date is typed.
 */
export function periodStartIssues(
  state: AssessmentSettings & { periods: CalendarPeriod[] },
  event: Pick<CalendarEvent, 'offers' | 'end'>,
  term: AcademicTerm,
): PeriodStartIssue[] {
  if (!event.end) return [];
  return event.offers.flatMap((offerId): PeriodStartIssue[] => {
    const period = startedPeriod(state, event, offerId, term);
    return period
      ? [{ offerId, period, message: `publique antes do início ${periodStartText(period)}` }]
      : [];
  });
}

/** The period of the offer's cycle that has started by the end of the date, if any. */
export function startedPeriod(
  state: AssessmentSettings & { periods: CalendarPeriod[] },
  event: Pick<CalendarEvent, 'end'>,
  offerId: string,
  term: AcademicTerm,
) {
  const period = cycleStart(state, offerId, term);
  return period && event.end >= period.start ? period : undefined;
}

/** “do período “Ano letivo”, em 1 de fevereiro de 2027”, naming the period when it has a name. */
export const periodStartText = (period: CalendarPeriod) =>
  `${period.name ? `do período “${period.name}”` : 'do período'}, em ${longDate(period.start)}`;
