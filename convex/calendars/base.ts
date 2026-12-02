import { readActivityDates } from '../../src/domain/calendar/civil-dates.ts';
import { applicableEvents, baseIdentity } from '../../src/domain/calendar/base';
import { rulesetVersion } from '../../src/domain/policies/registry';
import type { DomainState, institutionalEventSnapshot } from '../validators';
import type { Infer } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { catalogue } from '../catalogue/model';
import { clean, fail } from '../lib/shared';

type Snapshot = {
  rulesetVersion: string;
  revision: number;
  events: ReturnType<typeof readActivityDates<Infer<typeof institutionalEventSnapshot>>>[];
};
/** The base a calendar is assessed under, and the identity of its events a parecer is stamped with. */
function assess(state: DomainState, snapshot: Snapshot) {
  return {
    identity: baseIdentity(snapshot.events, state),
    snapshot,
    dto: {
      revision: snapshot.revision,
      rulesetVersion: snapshot.rulesetVersion,
      events: snapshot.events,
    },
  };
}
/** Until publication a calendar follows the base and the rules in force; its content keeps none. */
export function inspectBase(state: DomainState, base: Awaited<ReturnType<typeof catalogue>>) {
  return assess(state, {
    rulesetVersion: rulesetVersion(state),
    revision: base.revision,
    events: (
      clean(applicableEvents(base, state)) as Infer<typeof institutionalEventSnapshot>[]
    ).map(readActivityDates),
  });
}

/** A published calendar reads only the base and the rules frozen by its publication. */
export function frozenBase(
  state: DomainState,
  content: Pick<Doc<'calendarContents'>, 'publication'>,
) {
  const { publication } = content;
  if (!publication) return fail('O calendário publicado não guarda a base da publicação.', 500);
  return assess(state, {
    rulesetVersion: publication.rulesetVersion,
    revision: publication.catalogueRevision,
    events: publication.events.map(readActivityDates),
  });
}
