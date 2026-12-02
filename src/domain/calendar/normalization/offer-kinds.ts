import type { CalendarPolicy } from '../../policies/contract.ts';
import type { CalendarOffer } from '../model.ts';

type LinkedDate = { offers: string[]; activity?: { activityId: string } };
type Policy = Pick<CalendarPolicy, 'catalogue' | 'excludes'>;

/**
 * Whether a date of an activity may reach an offer. Only activities that name the kinds they
 * address (`offerKinds`, as art. 11, VII, since `consup-292-2027-v19`) leave some out. An offer
 * outside the norm (`excludes`) is never left out: it stays under its own regulation, to be
 * confirmed, as every screen shows it.
 */
export function addressesOffer(policy: Policy) {
  const restricted = new Map(
    policy.catalogue.flatMap((rule) => (rule.offerKinds ? [[rule.id, rule.offerKinds]] : [])),
  );
  return (activityId: string | undefined, offer: CalendarOffer) => {
    const kinds = restricted.get(activityId ?? '');
    return !kinds || kinds.includes(offer.kind) || policy.excludes(offer);
  };
}

/**
 * The dates with only the offers their activity reaches: an offer the activity leaves out leaves
 * the date, and a date left without offers leaves the calendar. Returns `undefined` when nothing
 * changes, so a save of a clean calendar keeps its content.
 */
export function dropUnreachedOffers<E extends LinkedDate>(
  events: readonly E[],
  offers: readonly CalendarOffer[],
  policy: Policy,
): E[] | undefined {
  const addresses = addressesOffer(policy);
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  let changed = false;
  const kept = events.flatMap((event) => {
    const reached = event.offers.filter((id) => {
      const offer = byId.get(id);
      return !offer || addresses(event.activity?.activityId, offer);
    });
    if (reached.length === event.offers.length) return [event];
    changed = true;
    return reached.length ? [{ ...event, offers: reached }] : [];
  });
  return changed ? kept : undefined;
}

/** The state whose dates reach only the offers of their activity; else unchanged. */
export function withUnreachedOffersDropped<
  S extends { offers: readonly CalendarOffer[]; events: readonly LinkedDate[] },
>(state: S, policy: Policy): S {
  const events = dropUnreachedOffers(state.events, state.offers, policy);
  return events ? { ...state, events } : state;
}
