import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { getReauth, setReauthHostIdentity, subscribeReauth, type ReauthRequest } from './reauth.ts';
import { lockDocumentScroll } from './document-scroll.ts';
import { TextField } from './ui/Field.tsx';
import { FormFeedback } from '../shared/forms/FormFeedback.tsx';
import { useDraftForm } from '../shared/forms/useDraftForm.ts';
import { useAccounts } from '../shared/convex/accounts.ts';
import { sessionIdentity, useSessionState } from '../app/session.tsx';
import './confirmation-dialog.css';
import './reauth-dialog.css';

function ReauthDialog({ request, email }: { request: ReauthRequest; email: string }) {
  const accounts = useAccounts();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const wasPending = useRef(false);
  const id = useId();
  const { form, values, submit, pending, error } = useDraftForm({
    defaultValues: { password: '' },
    onSubmit: async (value, { isCurrent }) => {
      await accounts.reauthenticate(value.password);
      if (isCurrent()) form.reset();
      request.finish('confirmed');
    },
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    const unlockScroll = lockDocumentScroll();
    dialog.showModal();
    passwordRef.current?.focus();
    return () => {
      dialog.close();
      unlockScroll();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      // React may replay effects in development; only a real unmount cancels.
      queueMicrotask(() => {
        if (!dialog.isConnected) request.finish('cancelled');
      });
    };
  }, [request]);

  useEffect(() => {
    if (wasPending.current && !pending && error) {
      passwordRef.current?.focus();
      passwordRef.current?.select();
    }
    wasPending.current = pending;
  }, [error, pending]);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog confirmation-dialog--primary reauth-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      aria-busy={pending}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const focusable = event.currentTarget.querySelectorAll<HTMLElement>(
          'input:not(:disabled):not([hidden]), button:not(:disabled)',
        );
        if (!focusable.length) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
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
        if (!pending) request.finish('cancelled');
      }}
    >
      <form className="reauth-dialog__form" onSubmit={submit}>
        <div className="confirmation-dialog__body">
          <div className="confirmation-dialog__icon">
            <ShieldCheck aria-hidden="true" size={26} />
          </div>
          <h2 id={`${id}-title`}>Confirme sua senha para continuar</h2>
          <p id={`${id}-description`}>
            Alterações de acesso exigem confirmação recente da sua identidade. Após confirmar, esta
            sessão ficará liberada pelos próximos 30 minutos.
          </p>
          {email ? <p className="reauth-dialog__account">Conta: {email}</p> : null}
          <fieldset className="reauth-dialog__fields" disabled={pending}>
            {email ? (
              <input
                type="email"
                name="email"
                value={email}
                readOnly
                autoComplete="username"
                hidden
              />
            ) : null}
            <TextField
              ref={passwordRef}
              disabled={pending}
              label="Sua senha atual"
              id="reauth-password"
              name="password"
              type="password"
              minLength={10}
              maxLength={128}
              required
              autoComplete="current-password"
              value={values.password}
              onValueChange={(value) => form.setFieldValue('password', value)}
            />
          </fieldset>
          <FormFeedback error={error} />
        </div>
        <div className="confirmation-dialog__actions">
          <button
            type="button"
            className="confirmation-dialog__cancel"
            disabled={pending}
            onClick={() => {
              if (!pending) request.finish('cancelled');
            }}
          >
            Cancelar
          </button>
          <button type="submit" className="confirmation-dialog__confirm" disabled={pending}>
            {pending ? (
              <LoaderCircle className="confirmation-dialog__spinner" aria-hidden="true" size={18} />
            ) : null}
            {pending ? 'Verificando…' : 'Confirmar e continuar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function ReauthDialogHost() {
  const session = useSessionState();
  const request = useSyncExternalStore(subscribeReauth, getReauth, () => null);
  const user = session.info?.user;
  const identity = user ? sessionIdentity(user) : 'public';
  const canReauthenticate = Boolean(
    session.isAuthenticated && user && user.role === 'ADMIN' && user.loginMethod === 'local',
  );
  const matchesIdentity = Boolean(request && request.identity === identity);

  useLayoutEffect(() => {
    setReauthHostIdentity(identity);
    return () => {
      setReauthHostIdentity(null);
    };
  }, [identity]);

  useEffect(() => {
    if (!request) return;
    if (!matchesIdentity) {
      request.finish('cancelled');
      return;
    }
    if (!canReauthenticate) {
      request.finish(user?.loginMethod === 'google' ? 'unavailable' : 'cancelled');
    }
  }, [canReauthenticate, matchesIdentity, request, user?.loginMethod]);

  if (!request || !matchesIdentity || !canReauthenticate) return null;
  return <ReauthDialog key={request.id} request={request} email={user!.email} />;
}
