import type { ReactNode } from 'react';
import type { ReturnedCriterion } from '#src/domain/reviews/returned-criteria.ts';
import { Notice } from '../../components/ui/Notice.tsx';
import { updatedLabel } from '../../shared/dates.ts';
import './lifecycle.css';

/**
 * The unmet criteria a return carried, each said once: its name, the reviewer's observation and,
 * where the campus edits, the way to what corrects it.
 */
export function ReturnedCriteria({
  criteria,
  action,
}: {
  criteria: readonly ReturnedCriterion[];
  /** Where each criterion is corrected; nothing when no step decides it. */
  action?: (criterionId: string, title: string) => ReactNode;
}) {
  return (
    // Without markers a list loses its role in Safari, so it is stated.
    <ul className="return-criteria" role="list" aria-label="Critérios não atendidos">
      {criteria.map(({ criterionId, title, note }) => (
        <li key={criterionId} data-returned-criterion={criterionId}>
          <div>
            <strong>{title}</strong>
            {note ? <p className="return-note-text">{note}</p> : null}
          </div>
          {action?.(criterionId, title)}
        </li>
      ))}
    </ul>
  );
}

/** The return, prominent where the campus edits: what the reviewer wrote and the unmet criteria. */
export function ReturnNote({
  lastReturn,
  criterionLink,
}: {
  lastReturn: {
    sequence: number;
    at: string;
    note: string;
    returnedCriteria?: readonly ReturnedCriterion[];
  } | null;
  criterionLink?: (criterionId: string, title: string) => ReactNode;
}) {
  if (!lastReturn) return null;
  const criteria = lastReturn.returnedCriteria ?? [];
  const count = criteria.length;
  return (
    <Notice tone="warning" title={`Devolução do envio ${lastReturn.sequence}`} id="return-note">
      <small>
        {count
          ? `${count} ${count === 1 ? 'critério não atendido' : 'critérios não atendidos'} · `
          : ''}
        devolvido em {updatedLabel(lastReturn.at)}
      </small>
      {lastReturn.note ? <p className="return-note-text">{lastReturn.note}</p> : null}
      {count ? <ReturnedCriteria criteria={criteria} action={criterionLink} /> : null}
    </Notice>
  );
}
