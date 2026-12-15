import { useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  MessageSquareText,
} from 'lucide-react';
import {
  groupReturnedCriteria,
  type ReturnedCriterion,
  type ReturnedCriterionStatus,
} from '#src/domain/reviews/returned-criteria.ts';
import { updatedLabel } from '../../shared/dates.ts';
import './lifecycle.css';

export type ReturnedCriterionKind = 'adjustment' | 'clarification';

const clarificationStatusLabel: Record<Exclude<ReturnedCriterionStatus, 'NAO_ATENDIDO'>, string> = {
  PENDENTE: 'A avaliar',
  ATENDIDO: 'Atendido',
  NAO_APLICAVEL: 'Não aplicável',
};

function readStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage may be unavailable in private browsing or restricted frames.
  }
}

function useCheckedCriteria(checklistKey: string) {
  const storageKey = `return-checklist:${checklistKey}`;
  const [checked, setChecked] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    const raw = readStorage(window.sessionStorage, storageKey);
    if (!raw) return new Set();
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? new Set(parsed.filter((item): item is string => typeof item === 'string'))
        : new Set();
    } catch {
      return new Set();
    }
  });

  const toggle = (criterionId: string) => {
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(criterionId)) next.delete(criterionId);
      else next.add(criterionId);
      if (typeof window !== 'undefined') {
        writeStorage(window.sessionStorage, storageKey, JSON.stringify([...next]));
      }
      return next;
    });
  };

  return { checked, toggle };
}

function CriterionStatusTag({
  status,
  kind,
}: {
  status?: ReturnedCriterionStatus;
  kind: ReturnedCriterionKind;
}) {
  if (kind === 'adjustment') {
    return <span className="return-status-tag return-status-tag--adjustment">Não atendido</span>;
  }
  const effective = status && status !== 'NAO_ATENDIDO' ? status : 'PENDENTE';
  const modifier =
    effective === 'ATENDIDO' ? 'met' : effective === 'NAO_APLICAVEL' ? 'na' : 'pending';
  return (
    <span className={`return-status-tag return-status-tag--${modifier}`}>
      {clarificationStatusLabel[effective]}
    </span>
  );
}

/**
 * The criteria a return carried, grouped into mandatory adjustments ("Não atendido") and
 * clarification observations (criteria with notes in any other status). Used in the reviewer's
 * return confirmation dialog and in the submission timeline.
 */
export function ReturnedCriteria({
  criteria,
  action,
}: {
  criteria: readonly ReturnedCriterion[];
  /** Where each criterion is addressed; nothing when no step decides it. */
  action?: (criterionId: string, title: string, kind: ReturnedCriterionKind) => ReactNode;
}) {
  const { adjustments, clarifications } = groupReturnedCriteria(criteria);
  return (
    <div className="return-criteria-groups">
      {adjustments.length ? (
        <div className="return-criteria-compact-group" data-return-group="adjustments">
          <p className="return-criteria-compact-title return-criteria-compact-title--adjustment">
            <AlertCircle size={15} aria-hidden="true" />
            <span>Adequações necessárias ({adjustments.length})</span>
          </p>
          {/* Without markers a list loses its role in Safari, so it is stated. */}
          <ul className="return-criteria" role="list" aria-label="Adequações necessárias">
            {adjustments.map(({ criterionId, title, note }) => (
              <li
                key={criterionId}
                data-returned-criterion={criterionId}
                data-return-kind="adjustment"
              >
                <div>
                  <strong>{title}</strong>
                  {note ? <p className="return-note-text">{note}</p> : null}
                </div>
                {action?.(criterionId, title, 'adjustment')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {clarifications.length ? (
        <div className="return-criteria-compact-group" data-return-group="clarifications">
          <p className="return-criteria-compact-title return-criteria-compact-title--clarification">
            <MessageSquareText size={15} aria-hidden="true" />
            <span>Solicitações de esclarecimento ({clarifications.length})</span>
          </p>
          <ul className="return-criteria" role="list" aria-label="Solicitações de esclarecimento">
            {clarifications.map(({ criterionId, title, note, status }) => (
              <li
                key={criterionId}
                data-returned-criterion={criterionId}
                data-return-kind="clarification"
              >
                <div>
                  <div className="return-criteria-inline-head">
                    <strong>{title}</strong>
                    <CriterionStatusTag status={status} kind="clarification" />
                  </div>
                  {note ? <p className="return-note-text">{note}</p> : null}
                </div>
                {action?.(criterionId, title, 'clarification')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ReturnGroupSection({
  kind,
  title,
  subtitle,
  items,
  open,
  onToggle,
  checked,
  onCheck,
  criterionLink,
}: {
  kind: ReturnedCriterionKind;
  title: string;
  subtitle: string;
  items: readonly ReturnedCriterion[];
  open: boolean;
  onToggle: () => void;
  checked: ReadonlySet<string>;
  onCheck?: (criterionId: string) => void;
  criterionLink?: (criterionId: string, title: string, kind: ReturnedCriterionKind) => ReactNode;
}) {
  const Icon = kind === 'adjustment' ? AlertCircle : MessageSquareText;
  const sectionId = `return-group-${kind}`;
  const doneInGroup = items.filter((item) => checked.has(item.criterionId)).length;
  return (
    <section
      className={`return-group return-group--${kind}`}
      data-return-group={kind}
      aria-labelledby={`${sectionId}-title`}
    >
      <h3 className="return-group__heading" id={`${sectionId}-title`}>
        <button
          type="button"
          className="return-group__toggle"
          aria-expanded={open}
          aria-controls={open ? `${sectionId}-list` : undefined}
          onClick={onToggle}
        >
          <Icon className="return-group__icon" size={18} aria-hidden="true" />
          <span className="return-group__labels">
            <span className="return-group__title-row">
              <span className="return-group__title">{title}</span>
              <span className="return-group__count">{items.length}</span>
              {doneInGroup > 0 ? (
                <span className="return-group__progress">
                  · {doneInGroup} {doneInGroup === 1 ? 'conferido' : 'conferidos'}
                </span>
              ) : null}
            </span>
            <span className="return-group__subtitle">{subtitle}</span>
          </span>
          {open ? (
            <ChevronUp className="return-group__chevron" size={18} aria-hidden="true" />
          ) : (
            <ChevronDown className="return-group__chevron" size={18} aria-hidden="true" />
          )}
        </button>
      </h3>
      {open ? (
        <ul
          id={`${sectionId}-list`}
          className="return-cards"
          role="list"
          aria-label={title}
          data-single={items.length === 1 || undefined}
        >
          {items.map(({ criterionId, title: criterionTitle, note, status }) => {
            const isChecked = checked.has(criterionId);
            const action = criterionLink?.(criterionId, criterionTitle, kind);
            return (
              <li
                key={criterionId}
                className={`return-card return-card--${kind}`}
                data-returned-criterion={criterionId}
                data-return-kind={kind}
                data-checked={isChecked || undefined}
              >
                <div className="return-card__head">
                  <strong className="return-card__title">{criterionTitle}</strong>
                  <CriterionStatusTag status={status} kind={kind} />
                </div>
                {note ? <p className="return-note-text return-card__body">{note}</p> : null}
                {onCheck || action ? (
                  <div className="return-card__footer">
                    {onCheck ? (
                      <label className="return-check">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => onCheck(criterionId)}
                        />
                        <span>{isChecked ? 'Conferido' : 'Marcar como conferido'}</span>
                      </label>
                    ) : (
                      <span />
                    )}
                    {action ? <div className="return-card__action">{action}</div> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

type LastReturnData = {
  submissionId?: string;
  sequence: number;
  at: string;
  note: string;
  returnedCriteria?: readonly ReturnedCriterion[];
};

/**
 * The return parecer shown to the campus in the calendar editor: structured, collapsible,
 * and organized into mandatory adjustments and clarification observations.
 */
export function ReturnNote({
  lastReturn,
  criterionLink,
}: {
  lastReturn: LastReturnData | null;
  criterionLink?: (criterionId: string, title: string, kind: ReturnedCriterionKind) => ReactNode;
}) {
  if (!lastReturn) return null;
  const submissionKey = lastReturn.submissionId ?? `seq-${lastReturn.sequence}`;
  return (
    <ReturnPanel
      key={submissionKey}
      submissionKey={submissionKey}
      lastReturn={lastReturn}
      criterionLink={criterionLink}
    />
  );
}

function ReturnPanel({
  submissionKey,
  lastReturn,
  criterionLink,
}: {
  submissionKey: string;
  lastReturn: LastReturnData;
  criterionLink?: (criterionId: string, title: string, kind: ReturnedCriterionKind) => ReactNode;
}) {
  const panelStorageKey = `return-panel-open:${submissionKey}`;
  const [panelOpen, setPanelOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = readStorage(window.sessionStorage, panelStorageKey);
    return saved === null ? true : saved === 'true';
  });
  const [messageOpen, setMessageOpen] = useState(true);
  const [adjustmentsOpen, setAdjustmentsOpen] = useState(true);
  const [clarificationsOpen, setClarificationsOpen] = useState(true);
  const { checked, toggle: toggleChecked } = useCheckedCriteria(submissionKey);

  const criteria = lastReturn.returnedCriteria ?? [];
  const { adjustments, clarifications } = groupReturnedCriteria(criteria);
  const totalCriteria = criteria.length;
  const hasBody = Boolean(lastReturn.note || totalCriteria > 0);
  const checkedCount = criteria.filter((item) => checked.has(item.criterionId)).length;
  const tone = adjustments.length > 0 ? 'adjustment' : 'clarification';

  const setOpenPersisted = (next: boolean) => {
    setPanelOpen(next);
    if (panelStorageKey && typeof window !== 'undefined') {
      writeStorage(window.sessionStorage, panelStorageKey, String(next));
    }
  };

  return (
    <section
      id="return-note"
      className={`return-panel return-panel--${tone}`}
      aria-labelledby="return-panel-title"
      data-expanded={hasBody && panelOpen ? 'true' : 'false'}
    >
      <div className="return-panel__header">
        <div className="return-panel__intro">
          <div className="return-panel__title-row">
            <h2 id="return-panel-title" className="return-panel__title">
              Devolução do envio {lastReturn.sequence}
            </h2>
            <span className="return-panel__date">devolvido em {updatedLabel(lastReturn.at)}</span>
          </div>
          {totalCriteria > 0 ? (
            <ul className="return-panel__summary" role="list" aria-label="Resumo das observações">
              {adjustments.length > 0 ? (
                <li className="return-pill return-pill--adjustment">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span>
                    {adjustments.length}{' '}
                    {adjustments.length === 1 ? 'adequação necessária' : 'adequações necessárias'}
                  </span>
                </li>
              ) : null}
              {clarifications.length > 0 ? (
                <li className="return-pill return-pill--clarification">
                  <MessageSquareText size={14} aria-hidden="true" />
                  <span>
                    {clarifications.length}{' '}
                    {clarifications.length === 1
                      ? 'solicitação de esclarecimento'
                      : 'solicitações de esclarecimento'}
                  </span>
                </li>
              ) : null}
              {checkedCount > 0 ? (
                <li className="return-pill return-pill--done">
                  <Check size={14} aria-hidden="true" />
                  <span>
                    {checkedCount} de {totalCriteria}{' '}
                    {checkedCount === 1 ? 'conferido' : 'conferidos'}
                  </span>
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
        {hasBody ? (
          <button
            type="button"
            className="ui-button ui-button--secondary return-panel__toggle"
            aria-expanded={panelOpen}
            aria-controls={panelOpen ? 'return-panel-body' : undefined}
            onClick={() => setOpenPersisted(!panelOpen)}
          >
            {panelOpen ? (
              <>
                Recolher <ChevronUp size={16} aria-hidden="true" />
              </>
            ) : (
              <>
                Ver parecer <ChevronDown size={16} aria-hidden="true" />
              </>
            )}
          </button>
        ) : null}
      </div>

      {hasBody && panelOpen ? (
        <div id="return-panel-body" className="return-panel__body">
          {lastReturn.note ? (
            <div className="return-message" data-open={messageOpen ? 'true' : 'false'}>
              <button
                type="button"
                className="return-message__toggle"
                aria-expanded={messageOpen}
                aria-controls={messageOpen ? 'return-message-content' : undefined}
                onClick={() => setMessageOpen((previous) => !previous)}
              >
                <span className="return-message__label">
                  <FileText size={16} aria-hidden="true" />
                  <span>Mensagem da PROENS</span>
                </span>
                {messageOpen ? (
                  <ChevronUp size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}
              </button>
              {messageOpen ? (
                <div id="return-message-content" className="return-message__content">
                  <p className="return-note-text">{lastReturn.note}</p>
                </div>
              ) : null}
            </div>
          ) : null}

          {adjustments.length > 0 ? (
            <ReturnGroupSection
              kind="adjustment"
              title="Adequações necessárias"
              subtitle="Critérios não atendidos que exigem ajuste no calendário."
              items={adjustments}
              open={adjustmentsOpen}
              onToggle={() => setAdjustmentsOpen((previous) => !previous)}
              checked={checked}
              onCheck={toggleChecked}
              criterionLink={criterionLink}
            />
          ) : null}

          {clarifications.length > 0 ? (
            <ReturnGroupSection
              kind="clarification"
              title="Solicitações de esclarecimento"
              subtitle="Observações registradas na análise para conferência ou esclarecimento do campus."
              items={clarifications}
              open={clarificationsOpen}
              onToggle={() => setClarificationsOpen((previous) => !previous)}
              checked={checked}
              onCheck={toggleChecked}
              criterionLink={criterionLink}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
