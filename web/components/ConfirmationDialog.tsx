import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, Info, LoaderCircle, Trash2 } from 'lucide-react';
import {
  getConfirmation,
  beginConfirmationOperation,
  subscribeConfirmation,
  type ConfirmationItem,
  type ConfirmationRequest,
} from './confirmation.ts';
import './confirmation-dialog.css';
import { lockDocumentScroll } from './document-scroll.ts';
import { Notice } from './ui/Notice.tsx';

const icons = { danger: Trash2, primary: Info, warning: AlertTriangle, success: CheckCircle2 };

function ItemBody({ item }: { item: ConfirmationItem }) {
  return (
    <>
      <strong>{item.title}</strong>
      {item.badges?.length ? (
        <span className="confirmation-dialog__badges">
          {item.badges.map((badge) => (
            <span key={badge} className="ui-status ui-status--neutral">
              {badge}
            </span>
          ))}
        </span>
      ) : null}
      {item.detail ? <span className="confirmation-dialog__detail">{item.detail}</span> : null}
    </>
  );
}

function ConfirmationDialog({ request }: { request: ConfirmationRequest }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const wasPending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const intent = request.intent ?? 'primary';
  const Icon = icons[intent];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    const unlockScroll = lockDocumentScroll();
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      dialog.close();
      unlockScroll();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      // React may replay effects in development; only a real unmount cancels.
      queueMicrotask(() => {
        if (!dialog.isConnected) request.finish(false);
      });
    };
  }, [request]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (
      wasPending.current &&
      !pending &&
      dialog?.open &&
      !dialog.contains(document.activeElement)
    ) {
      cancelRef.current?.focus();
    }
    wasPending.current = pending;
  }, [pending]);

  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    const finishOperation = beginConfirmationOperation();
    setPending(true);
    setError('');
    try {
      await request.onConfirm?.();
      request.finish(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível concluir. Tente novamente.',
      );
    } finally {
      finishOperation();
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={`confirmation-dialog confirmation-dialog--${intent}`}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      aria-busy={pending}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons =
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        if (!buttons.length) {
          event.preventDefault();
          return;
        }
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const active = document.activeElement;
        if (!event.currentTarget.contains(active) || active === event.currentTarget) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy.current) request.finish(false);
      }}
    >
      <div className="confirmation-dialog__body">
        <div className="confirmation-dialog__icon">
          <Icon aria-hidden="true" size={26} />
        </div>
        <h2 id={`${id}-title`}>{request.title}</h2>
        <div id={`${id}-description`}>
          <p>{request.description}</p>
          {request.items?.length ? (
            <ul className="confirmation-dialog__items">
              {request.items.map((item) =>
                typeof item === 'string' ? (
                  <li key={item}>{item}</li>
                ) : (
                  <li key={item.key} className="confirmation-dialog__item">
                    {item.onSelect ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          request.finish(false);
                          item.onSelect?.();
                        }}
                      >
                        <ItemBody item={item} />
                      </button>
                    ) : (
                      <div>
                        <ItemBody item={item} />
                      </div>
                    )}
                  </li>
                ),
              )}
            </ul>
          ) : null}
          {request.consequence ? (
            <Notice tone="warning" className="confirmation-dialog__consequence">
              {request.consequence}
            </Notice>
          ) : null}
        </div>
        {error ? (
          <Notice tone="danger" announce="assertive" className="confirmation-dialog__error">
            {error}
          </Notice>
        ) : null}
      </div>
      <div className="confirmation-dialog__actions">
        <button
          ref={cancelRef}
          type="button"
          className="confirmation-dialog__cancel"
          disabled={pending}
          onClick={() => {
            if (!busy.current) request.finish(false);
          }}
        >
          {request.cancelLabel ?? 'Cancelar'}
        </button>
        <button
          type="button"
          className="confirmation-dialog__confirm"
          disabled={pending}
          onClick={() => {
            void confirm();
          }}
        >
          {pending ? (
            <LoaderCircle className="confirmation-dialog__spinner" aria-hidden="true" size={18} />
          ) : null}
          {pending ? (request.pendingLabel ?? 'Aguarde…') : request.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export default function ConfirmationDialogHost() {
  const request = useSyncExternalStore(subscribeConfirmation, getConfirmation, () => null);
  return request ? <ConfirmationDialog key={request.id} request={request} /> : null;
}
