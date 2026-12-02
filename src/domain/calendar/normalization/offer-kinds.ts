import type { CalendarPolicy } from '../../policies/contract.ts';
import type { OfferKind } from '../model.ts';

type LinkedDate = { offers: string[]; activity?: { activityId: string } };

/**
 * Whether a date of an activity may reach an offer of a kind. Only activities that name the kinds
 * they address (`offerKinds`, as art. 11, VII, since `consup-292-2027-v19`) leave some out.
 */
export function addressesKind(policy: Pick<CalendarPolicy, 'catalogue'>) {
  const restricted = new Map(
    policy.catalogue.flatMap((rule) => (rule.offerKinds ? [[rule.id, rule.offerKinds]] : [])),
  );
  return (activityId: string | undefined, kind: OfferKind) =>
    restricted.get(activityId ?? '')?.includes(kind) ?? true;
}

/**
 * The dates with only the offers their activity reaches: an offer of another kind leaves the date,
 * and a date left without offers leaves the calendar. Returns `undefined` when nothing changes, so
 * a save of a clean calendar keeps its content.
 */
export function dropUnreachedOffers<E extends LinkedDate>(
  events: readonly E[],
  offers: readonly { id: string; kind: OfferKind }[],
  policy: Pick<CalendarPolicy, 'catalogue'>,
): E[] | undefined {
  const addresses = addressesKind(policy);
  const kindOf = new Map(offers.map((offer) => [offer.id, offer.kind]));
  let changed = false;
  const kept = events.flatMap((event) => {
    const reached = event.offers.filter((id) => {
      const kind = kindOf.get(id);
      return kind === undefined || addresses(event.activity?.activityId, kind);
    });
    if (reached.length === event.offers.length) return [event];
    changed = true;
    return reached.length ? [{ ...event, offers: reached }] : [];
  });
  return changed ? kept : undefined;
}

/** The state whose dates reach only the offers of their activity; else unchanged. */
export function withUnreachedOffersDropped<
  S extends { offers: readonly { id: string; kind: OfferKind }[]; events: readonly LinkedDate[] },
>(state: S, policy: Pick<CalendarPolicy, 'catalogue'>): S {
  const events = dropUnreachedOffers(state.events, state.offers, policy);
  return events ? { ...state, events } : state;
}
