import { longDate } from '#src/domain/date-labels.ts';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Notice } from '../../components/ui/Notice.tsx';
import { announcedRuleChanges, rulesetVersion } from '#src/domain/policies/registry.ts';
import type { CalendarRecord, CalendarState } from './types.ts';
import { editorPages } from './editor-steps.ts';
import { useCalendarEditor } from './session/CalendarEditorProvider.tsx';

/**
 * Tells the rules adopted since the calendar was last saved, which already apply: nothing here asks
 * for a decision. A save that changes the calendar ends the news; the notice stays for the session
 * it appeared in.
 *
 * Institutional events are not told here: the calendar keeps no copy of the base to compare with
 * before its publication, and what a changed event leaves inconsistent is an ordinary pendency.
 */
export default function BaseChangesNotice() {
  const { record, state, readOnly } = useCalendarEditor();
  const [dismissed, setDismissed] = useState(false);
  const [shown, setShown] = useState<ReturnType<typeof announcement>>(null);
  const current = readOnly ? null : announcement(record, state);
  if (current && current.key !== shown?.key) setShown(current);
  if (dismissed || !shown) return null;
  return (
    <Notice
      id="base-changes-notice"
      tone="info"
      title={shown.title}
      onDismiss={() => setDismissed(true)}
      actions={
        <Link
          to={editorPages.issues.path}
          params={{ calendarId: record.id }}
          search={(previous) => previous}
        >
          Ver pendências
        </Link>
      }
    >
      <ul>
        {shown.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {shown.review && <p>Se já houver parecer, ele precisará ser refeito sob estas regras.</p>}
    </Notice>
  );
}

function announcement(record: CalendarRecord, state: CalendarState) {
  const changes = announcedRuleChanges(rulesetVersion(state), record.updatedAt);
  const latest = changes.at(-1)?.date;
  if (!latest) return null;
  const items = changes.map((change) => change.summary);
  return {
    key: items.join('|'),
    title: `As regras de ${record.state.year} mudaram em ${longDate(latest)}. As novas regras não alteraram suas datas.`,
    items,
    review: record.status === 'devolvido' && changes.some((change) => change.effect === 'tightens'),
  };
}
