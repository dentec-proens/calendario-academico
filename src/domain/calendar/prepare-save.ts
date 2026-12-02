import type { CalendarContent, DateFields } from './model.ts';
import { equalValues } from '../../shared/equal.ts';
import { inheritedEvents } from '../institution/catalogue.ts';
import { applyObservances, validateObservances } from './observances.ts';
import { invalidCalendar } from './normalization/input.ts';
import { validateAddedOffers } from './organization/offers.ts';
import { normalizeOfferCalendar, offerCalendarContent } from './normalization/normalize.ts';
import { kinds } from './offers.ts';
import { policyFor } from '../policies/registry.ts';
import { withPedagogicalMeetingsMerged } from './normalization/pedagogical-meetings.ts';
import { withRetiredActivitiesDropped } from './normalization/retired-activities.ts';

type OfferState = CalendarContent & { year: number; campus?: string };

/**
 * The rules stamp a stored content already has. Until publication a calendar follows the rules in
 * force, so a save never writes one: it keeps whatever was stored, and nothing reads it before the
 * publication freezes the rules.
 */
function storedStamp(stored: unknown): Pick<CalendarContent, 'rulesetVersion'> {
  const stamp = (stored as { rulesetVersion?: unknown } | null)?.rulesetVersion;
  return typeof stamp === 'string' ? { rulesetVersion: stamp } : {};
}

/** Save boundary of the editor; the backend retains concurrency, authorization and final confirmation. */
export function prepareOfferCalendarSave<E extends DateFields & { active: boolean }>(
  stored: OfferState,
  edited: OfferState,
  context: {
    storedContent: unknown;
    catalogue: { events: E[] };
    /** A draft may drop an offer (`removeOffer`); a calendar once submitted keeps its offers. */
    allowOfferRemoval?: boolean;
  },
) {
  // A tab opened before a merge of activities, or a calendar back in editing, still links dates to
  // the activity that left: both sides move them first, so the link is kept and the save goes on.
  if (edited.year !== stored.year) invalidCalendar('O ano não pode mudar neste registro.');
  const policy = policyFor(stored.year);
  // Dates of a retired activity leave the same way: the activity asks for nothing anymore.
  const previous = withRetiredActivitiesDropped(
    withPedagogicalMeetingsMerged(stored, policy),
    policy,
  );
  const proposed = withRetiredActivitiesDropped(
    withPedagogicalMeetingsMerged(edited, policy),
    policy,
  );
  for (const old of previous.offers) {
    const next = proposed.offers.find((offer) => offer.id === old.id);
    if (!next) {
      if (context.allowOfferRemoval) continue;
      return invalidCalendar('Ofertas existentes não podem ser removidas por esta operação.');
    }
    if (next.kind !== old.kind) invalidCalendar('O tipo de uma oferta existente não pode mudar.');
  }
  // Removed offers leave nothing behind: normalization refuses a date or period that names one.
  const previousIds = previous.offers
    .map((offer) => offer.id)
    .filter((id) => proposed.offers.some((offer) => offer.id === id));
  // Adding an offer does not extend the offers existing dates list.
  const state = normalizeOfferCalendar({ ...proposed, campus: previous.campus ?? '' }, previous);
  validateAddedOffers(previousIds, state);
  const inherited = inheritedEvents(context.catalogue, previous.year, state.offers);
  validateObservances(inherited, state, previous);
  // What the campus wrote, and only that: the version moves only when it changes.
  const { rulesetVersion: _inForce, ...written } = offerCalendarContent(state);
  const content: CalendarContent = { ...written, ...storedStamp(context.storedContent) };
  return {
    state,
    content,
    offerKinds: kinds(state),
    institutionalSnapshot: applyObservances(inherited, state),
    unchanged: equalValues(context.storedContent, content),
  };
}
