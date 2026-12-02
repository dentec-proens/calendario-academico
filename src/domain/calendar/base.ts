import { inheritedEvents, type CatalogueEvent } from '../institution/catalogue.ts';
import { applyObservances, type ObservanceState } from './observances.ts';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { equalValues } from '../../shared/equal.ts';
import type { CalendarOffer, InstitutionalEventSnapshot } from './model.ts';
import { kinds } from './offers.ts';
import {
  bindsRuleset,
  equivalentRulesets,
  reviewBoundary,
  rulesetChangesBetween,
  rulesetVersion,
} from '../policies/registry.ts';

export interface BaseDocument {
  id: string;
  year: number;
  type: string;
  title: string;
  source: string;
  hash: string;
  filename: string;
}
export interface BaseSnapshot<
  E extends InstitutionalEventSnapshot = InstitutionalEventSnapshot,
  D extends BaseDocument = BaseDocument,
> {
  revision: number;
  events: E[];
  documents: D[];
  rulesetVersion?: string;
}
export interface BaseScope {
  year: number;
  rulesetVersion?: string;
  offers: CalendarOffer[];
}

const scopeKinds = (scope: BaseScope): string[] => kinds({ offers: scope.offers });

function eventKinds(event: InstitutionalEventSnapshot, scope: BaseScope): string[] {
  return scope.offers.filter((offer) => event.offers.includes(offer.id)).map((offer) => offer.kind);
}

/**
 * Content compared by the base identity. The keys are historical (format 4): `kind` carries the
 * effect, so identities stored in reviews (`reviews.baseIdentity`) keep matching after each
 * conversion without a new identity version.
 */
function eventContent(event: InstitutionalEventSnapshot, scope: BaseScope) {
  return {
    id: event.id,
    name: event.name,
    start: event.originalStart ?? event.start,
    end: event.originalEnd ?? event.end,
    kind: event.effect,
    category: event.category ?? '',
    evidence: event.evidence,
    source: event.source ?? '',
    // Snapshots have no activity link: the historical key is constant.
    requirementId: '',
    hours: event.hours ?? null,
    modalities: [
      ...new Set(eventKinds(event, scope).filter((item) => scopeKinds(scope).includes(item))),
    ].sort(),
  };
}
function documentContent(document: BaseDocument) {
  const { id, year, type, title, source, hash, filename } = document;
  return { id, year, type, title, source, hash, filename };
}
function ordered<T extends { id: string }>(items: T[]) {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
function changes<T extends { id: string }>(before: T[], after: T[], content: (item: T) => unknown) {
  const previous = new Map(before.map((item) => [item.id, item]));
  const current = new Map(after.map((item) => [item.id, item]));
  return {
    added: ordered(after.filter((item) => !previous.has(item.id))),
    removed: ordered(before.filter((item) => !current.has(item.id))),
    changed: ordered(after).flatMap((item) => {
      const old = previous.get(item.id);
      return old && !equalValues(content(old), content(item)) ? [{ before: old, after: item }] : [];
    }),
  };
}
function hasChanges(diff: { added: unknown[]; removed: unknown[]; changed: unknown[] }) {
  return diff.added.length + diff.removed.length + diff.changed.length > 0;
}
function identity(snapshot: BaseSnapshot, scope: BaseScope) {
  return (
    (bindsRuleset(snapshot.rulesetVersion)
      ? `base-v2:${reviewBoundary(snapshot.rulesetVersion)}:`
      : 'base-v1:') +
    bytesToHex(
      sha256(
        new TextEncoder().encode(
          JSON.stringify({
            year: scope.year,
            modalities: [...new Set(scopeKinds(scope))].sort(),
            events: ordered(snapshot.events).map((event) => eventContent(event, scope)),
            documents: ordered(snapshot.documents).map(documentContent),
          }),
        ),
      ),
    )
  );
}

/**
 * The only policy for institutional-base equivalence. Revision is a concurrency marker, not content.
 * Until it is published, a calendar always follows the base and the rules in force, whatever its
 * status: this tells what differs from the copy it stored, and nothing here asks for anything. A
 * calendar being edited records the difference on its next save. Under review, a change of events
 * outdates the parecer, whose identity is this one, and the reviewer reassesses it; new rules reopen
 * the criteria they reach. Only a pendency they leave, which the campus corrects, asks for a return.
 *
 * Documents are reference material and never make a calendar differ. Each calendar's stored list
 * stays in the identity only so that the identities recorded by existing reviews keep matching.
 */
export function inspect<E extends InstitutionalEventSnapshot, D extends BaseDocument>(
  previous: BaseSnapshot<E, D>,
  current: Omit<BaseSnapshot<E, D>, 'documents'>,
  scope: BaseScope,
) {
  const events = changes(previous.events, current.events, (event) => eventContent(event, scope));
  const rules = {
    before: previous.rulesetVersion,
    after: current.rulesetVersion,
    changed:
      bindsRuleset(current.rulesetVersion) &&
      !equivalentRulesets(previous.rulesetVersion, current.rulesetVersion),
    changes: rulesetChangesBetween(previous.rulesetVersion, current.rulesetVersion),
  };
  const unchanged = previous.revision === current.revision ? 'current' : 'equivalent';
  const kind = hasChanges(events) ? 'events' : rules.changed ? 'rules' : unchanged;
  return {
    kind,
    identity: identity({ ...current, documents: previous.documents }, scope),
    rules,
    events,
  };
}

/** The base content an identity stands for, apart from the ruleset `base-v2` binds to it. */
const identityContent = (identity: string) => identity.slice(identity.lastIndexOf(':') + 1);

/**
 * Whether a review still applies to the calendar version and base content it was saved against,
 * rules aside: a new ruleset changes the identity's prefix, never its content, and the criteria it
 * reopened are reassessed one by one instead.
 */
export function reviewStampsCurrent(
  review: { calendarVersion: number; catalogueRevision: number; baseIdentity?: string },
  calendarVersion: number | undefined,
  current: { revision: number; identity?: string },
) {
  return (
    review.calendarVersion === calendarVersion &&
    (review.baseIdentity && current.identity
      ? identityContent(review.baseIdentity) === identityContent(current.identity)
      : review.catalogueRevision === current.revision)
  );
}

export function reviewIsCurrent(
  review:
    | {
        calendarVersion: number;
        catalogueRevision: number;
        baseIdentity?: string;
        rulesetVersion?: string;
      }
    | null
    | undefined,
  calendarVersion: number | undefined,
  current: { revision: number; identity?: string; rulesetVersion?: string },
) {
  const declaredRules =
    current.rulesetVersion ??
    (current.identity?.startsWith('base-v2:') ? current.identity.split(':')[1] : undefined);
  const requiredRules = bindsRuleset(declaredRules) ? declaredRules : undefined;
  return Boolean(
    review &&
    (!requiredRules || equivalentRulesets(review.rulesetVersion, requiredRules)) &&
    review.calendarVersion === calendarVersion &&
    (review.baseIdentity && current.identity
      ? review.baseIdentity === current.identity
      : review.catalogueRevision === current.revision),
  );
}

/** Read the same assessment from persisted calendar records in either adapter. */
export function inspectCalendar<E extends InstitutionalEventSnapshot, D extends BaseDocument>(
  record: {
    state: BaseScope;
    catalogueRevision: number;
    institutionalSnapshot: E[];
    documentSnapshot: D[];
  },
  latest: {
    currentCatalogueRevision: number;
    institutionalEvents: E[];
    currentRulesetVersion?: string;
  },
) {
  return inspect(
    {
      revision: record.catalogueRevision,
      events: record.institutionalSnapshot,
      documents: record.documentSnapshot,
      rulesetVersion: record.state.rulesetVersion,
    },
    {
      revision: latest.currentCatalogueRevision,
      events: latest.institutionalEvents,
      rulesetVersion: latest.currentRulesetVersion ?? rulesetVersion(record.state),
    },
    record.state,
  );
}

/** Inspect removals even when a campus adjustment refers to an event no longer published.
 * Applying the calendar still validates that adjustment through the normal commands. */
export function applicableEvents<T extends CatalogueEvent>(
  catalogue: { events: T[] },
  scope: BaseScope & ObservanceState,
) {
  const published = inheritedEvents(catalogue, scope.year, scope.offers);
  return applyObservances(published, scope);
}
