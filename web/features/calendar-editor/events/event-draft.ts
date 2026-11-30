import { civilDate } from '../../../../src/domain/civil-date.ts';
import type {
  ActivityPlanItem,
  AssessmentSettings,
  CalendarOffer,
} from '#src/domain/calendar/model.ts';
import { applicabilityFor } from '#src/domain/policies/registry.ts';
import { eventCategory } from '#src/domain/calendar/activities/categories.ts';
import { offerIds, offerFor } from '#src/domain/calendar/offers.ts';
import type { CalendarEvent, OfferId } from '../types.ts';

export type EventContext =
  | { kind: 'new' }
  | { kind: 'event'; eventId: string }
  /** A generated activity, by the key of its link (`activityKey`); `eventId` when editing a date. */
  | { kind: 'activity'; key: string; eventId?: string };
/** Campus events described by their purpose; each answer sets the count effect and category. */
export const eventTypes = [
  { id: 'holiday', label: 'Feriado (suspende aulas)', effect: 'exclude', category: 'feriado' },
  { id: 'recess', label: 'Recesso (suspende aulas)', effect: 'exclude', category: 'recesso' },
  {
    id: 'extra-day',
    label: 'Dia letivo extra ou reposição',
    effect: 'include',
    category: 'sabado',
  },
  {
    id: 'campus-event',
    label: 'Evento ou atividade do campus',
    effect: 'note',
    category: 'evento',
  },
  { id: 'deadline', label: 'Prazo', effect: 'note', category: 'prazo' },
] as const;
export type EventType = (typeof eventTypes)[number]['id'];

/** The answer matching a saved effect and category, or none when they were combined freely. */
export function eventTypeOf(event: { effect: string; category?: string }): '' | EventType {
  return (
    eventTypes.find((type) => type.effect === event.effect && type.category === event.category)
      ?.id ?? ''
  );
}

export interface EventValues {
  name: string;
  start: string;
  end: string;
  effect: '' | 'include' | 'exclude' | 'note';
  category: string;
  offers: OfferId[];
  hours: string;
  /** Interface answer to "O que é este evento?"; `effect` and `category` hold the record. */
  eventType: '' | EventType;
  /** **Data interna (art. 18)**: only offered while effect and category allow it. */
  internal: boolean;
}
export const emptyEvent = (offers: OfferId[]): EventValues => ({
  name: '',
  start: '',
  end: '',
  effect: '',
  category: 'recesso',
  offers,
  hours: '',
  eventType: '',
  internal: false,
});
export function eventValues(event: CalendarEvent): EventValues {
  return {
    name: event.name,
    start: event.start,
    end: event.end,
    effect: event.effect,
    category: eventCategory(event),
    offers: event.offers,
    hours: event.hours === undefined ? '' : String(event.hours),
    eventType: event.activity ? '' : eventTypeOf(event),
    internal: event.internal === true,
  };
}

/**
 * Builds the date written by the form, without link: the date command decides it from the
 * context. Editing starts from the saved record, so fields the form does not show
 * survive. A manual edit ends the automatic stage distribution.
 */
export function eventFromValues(
  value: EventValues,
  target: {
    id: string;
    base?: CalendarEvent;
  },
): Omit<CalendarEvent, 'activity'> {
  if (!value.effect) throw new Error('Escolha o efeito na contagem.');
  const {
    assessmentAutoStart: _automatic,
    activity: _link,
    ...kept
  } = target.base ?? ({} as Partial<CalendarEvent>);
  return {
    ...kept,
    id: target.id,
    name: value.name,
    start: civilDate(value.start),
    end: civilDate(value.end),
    effect: value.effect,
    category:
      target.base && !target.base.category && value.category === eventCategory(target.base)
        ? undefined
        : value.category,
    offers: value.offers,
    hours: value.hours ? Number(value.hours) : undefined,
    // The municipal cause no longer extends any deadline (v13): an edited date drops it.
    deadlineExtensionCause: undefined,
    // Marking or unmarking keeps ID, dates and offers; the command checks eligibility.
    internal: value.internal ? true : undefined,
  };
}

/** Offers a record of this activity may cover: a stage belongs to exactly one offer. */
export function recordOffers(state: { offers: CalendarOffer[] }, requirement?: ActivityPlanItem) {
  const ids = offerIds(state);
  const requiredOffer = requirement?.offerId;
  return requiredOffer
    ? ids.filter((id) => id === requiredOffer)
    : ids.filter((id) => !requirement?.offerIds || requirement.offerIds.includes(id));
}

/** Values prepared for a new record of an activity, before any input. */
export function activityDraft(
  state: AssessmentSettings & { year: number; offers: CalendarOffer[] },
  requirement: ActivityPlanItem,
): EventValues {
  const valid = recordOffers(state, requirement);
  // Required offers, and optional ones the norm recommends; never an offer it does not cover.
  const pertinent = valid.filter((modality) => {
    const applicability = applicabilityFor(state, requirement, modality);
    return (
      applicability === 'required' ||
      (applicability === 'optional' &&
        Boolean(requirement.recommendedFor?.includes(offerFor(state, modality)!.kind)))
    );
  });
  const modalities = pertinent.length
    ? pertinent
    : requirement.modalities?.length && !requirement.offerId
      ? valid.filter((modality) =>
          requirement.modalities?.includes(offerFor(state, modality)!.kind),
        )
      : valid;
  return {
    ...emptyEvent(modalities),
    name: requirement.name,
    effect: 'note',
    category: requirement.defaultCategory ?? 'prazo',
  };
}
