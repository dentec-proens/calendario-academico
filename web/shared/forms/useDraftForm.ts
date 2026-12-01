import { useForm, useStore } from '@tanstack/react-form';
import {
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import { nativeError } from '../convex/errors.ts';
import { useFormDrafts, type DraftCompletion } from './drafts.tsx';
import { equalValues } from '#src/shared/equal.ts';

interface DraftFormOptions<T extends object, R = void> {
  defaultValues: T;
  /** Only non-sensitive values; credentials and tokens must stay ephemeral. */
  draftKey?: string;
  /** Fields remain in the live Form only; their values and metadata are not cached. */
  excludeFromDraft?: ReadonlyArray<keyof T>;
  /** Browsing preferences are cached but do not represent unapplied data. */
  nonEditingFields?: ReadonlyArray<keyof T>;
  /** Runs only for field interactions, never when resetting or adopting remote values. */
  onChange?: (value: T) => void;
  /** What it returns reaches `onSavedElsewhere` of a form mounted again while it ran. */
  onSubmit: (value: T, operation: { isCurrent: () => boolean }) => Promise<R> | R;
  /**
   * A submission started by an earlier instance of this draft, which left while it ran, succeeded:
   * `changed` when the draft was edited since. Without it, an unchanged draft resets to
   * `defaultValues` and a changed one stays as it is.
   */
  onSavedElsewhere?: (result: R, changed: boolean) => void;
  onError?: (message: string) => void;
}

export function useDraftForm<T extends object, R = void>(options: DraftFormOptions<T, R>) {
  const { defaultValues, onError } = options;
  const drafts = useFormDrafts();
  const privateId = useId();
  const { draftKey } = options;
  const excluded = useMemo(
    () => new Set(options.excludeFromDraft?.map(String) ?? []),
    [options.excludeFromDraft],
  );
  const identity = draftKey ?? privateId;
  function readInitial() {
    const defaults = {
      values: options.defaultValues,
      baseline: options.defaultValues,
      fieldMetaBase: {},
    };
    const saved = draftKey && drafts ? drafts.read(draftKey, defaults) : defaults;
    return {
      identity,
      drafts,
      state: { ...saved, values: { ...options.defaultValues, ...saved.values } },
      baseline: { ...options.defaultValues, ...saved.baseline },
    };
  }
  const [stored, setInitial] = useState(readInitial);
  // A new identity (another draft key) reads its draft in this same render, so the form created
  // for it starts from that draft, not from the values and field state of the previous key.
  const initial = stored.identity !== identity || stored.drafts !== drafts ? readInitial() : stored;
  if (initial !== stored) setInitial(initial);
  const baselineForEvents = useRef(initial.baseline);
  useLayoutEffect(() => {
    baselineForEvents.current = initial.baseline;
  }, [initial.baseline]);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const busy = useRef<string | null>(null);
  const began = useRef(false);
  const currentIdentity = useRef(identity);
  useEffect(() => {
    currentIdentity.current = identity;
  }, [identity]);
  const form = useForm({
    formId: draftKey && !excluded.size ? `inspect:${draftKey}` : `private:${draftKey ?? privateId}`,
    defaultValues: initial.state.values,
    defaultState: { values: initial.state.values, fieldMetaBase: initial.state.fieldMetaBase },
    listeners: {
      onChange: ({ formApi }) => {
        if (!options.onChange || drafts?.protection.locked) return;
        setError('');
        try {
          options.onChange(formApi.state.values);
        } catch (cause) {
          const message = nativeError(cause).message;
          setError(message);
          options.onError?.(message);
        }
      },
    },
    onSubmit: async ({ value }) => {
      const submittedIdentity = identity;
      // Refused here, after `submit` or `submitNow` let it through: `start` tells its caller.
      if (drafts?.protection.locked) return;
      const operation = drafts?.begin(identity);
      if (operation === null) return;
      began.current = true;
      busy.current = submittedIdentity;
      let failure: string | undefined;
      let result: R | undefined;
      setError('');
      try {
        result = await options.onSubmit(value, {
          isCurrent: () => mounted.current && currentIdentity.current === submittedIdentity,
        });
      } catch (cause) {
        failure = nativeError(cause).message;
        if (mounted.current && currentIdentity.current === submittedIdentity) {
          const message = nativeError(cause).message;
          setError(message);
          options.onError?.(message);
        }
        throw cause;
      } finally {
        const delivered = mounted.current && currentIdentity.current === submittedIdentity;
        if (drafts && operation) drafts.finish(identity, operation, failure, result, delivered);
        if (busy.current === submittedIdentity) busy.current = null;
      }
    },
  });
  const managedForm = useMemo(() => {
    // reset establishes a new baseline. Keep the hook's options aligned with it
    // so a subsequent render does not restore the initial subscription snapshot.
    const reset: typeof form.reset = (values, resetOptions) => {
      const next = values ?? initial.baseline;
      if (next && !resetOptions?.keepDefaultValues) {
        baselineForEvents.current = next;
        setInitial((current) => ({
          ...current,
          baseline: next,
          state: { values: next, baseline: next, fieldMetaBase: {} },
        }));
      }
      form.reset(next, resetOptions);
      if (draftKey && !resetOptions?.keepDefaultValues) drafts?.clear(draftKey);
    };
    const managed = Object.create(form) as typeof form;
    managed.reset = reset;
    return managed;
  }, [draftKey, drafts, form, initial.baseline]);
  const values = useStore(form.store, (state) => state.values);
  const nonEditing = useMemo(
    () => new Set(options.nonEditingFields?.map(String) ?? []),
    [options.nonEditingFields],
  );
  function hasChanges(values: T, baseline: T = initial.baseline) {
    const editable = (value: object) =>
      Object.fromEntries(Object.entries(value).filter(([key]) => !nonEditing.has(key)));
    return !equalValues(editable(values), editable(baseline));
  }
  const dirty = useStore(form.store, (state) => hasChanges(state.values));
  const localPending = useStore(form.store, (state) => state.isSubmitting);
  const sharedPending = useSyncExternalStore(
    drafts?.subscribe ?? emptySubscribe,
    () => Boolean(drafts?.pending(identity)),
    () => false,
  );
  const pending = localPending || sharedPending;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const liveRisk = useRef<() => boolean>(() => true);
  useLayoutEffect(() => {
    liveRisk.current = () =>
      hasChanges(form.state.values, baselineForEvents.current) ||
      form.state.isSubmitting ||
      busy.current === identity;
  });
  useLayoutEffect(() => {
    if (!drafts) return;
    const unregister = drafts.protection.register(() =>
      liveRisk.current() ? { kind: 'form', loss: true } : null,
    );
    const subscription = form.store.subscribe(() => drafts.protection.publish());
    return () => {
      unregister();
      subscription.unsubscribe();
    };
  }, [drafts, form, identity]);

  useLayoutEffect(() => {
    if (!draftKey || !drafts) return;
    const href = window.location.pathname;
    let active = true;
    let previousValues = form.state.values;
    let previousBaseline = baselineForEvents.current;
    const subscription = form.store.subscribe(() => {
      if (!active) return;
      const unchanged =
        equalValues(previousValues, form.state.values) &&
        equalValues(previousBaseline, baselineForEvents.current);
      previousValues = form.state.values;
      previousBaseline = baselineForEvents.current;
      // A metadata-only publication must never resurrect an explicitly discarded draft.
      if (unchanged && !drafts.has(draftKey)) return;
      if (equalValues(form.state.values, baselineForEvents.current)) {
        drafts.clear(draftKey);
        return;
      }
      const cacheable = (value: object) =>
        Object.fromEntries(
          Object.entries(value).filter(([key]) => !excluded.has(key) && !nonEditing.has(key)),
        );
      drafts.write(
        draftKey,
        {
          baseline: Object.fromEntries(
            Object.entries(baselineForEvents.current).filter(([key]) => !excluded.has(key)),
          ),
          values: Object.fromEntries(
            Object.entries(form.state.values).filter(([key]) => !excluded.has(key)),
          ),
          fieldMetaBase: Object.fromEntries(
            Object.entries(form.state.fieldMetaBase).filter(
              ([key]) =>
                ![...excluded].some(
                  (field) =>
                    key === field || key.startsWith(`${field}.`) || key.startsWith(`${field}[`),
                ),
            ),
          ),
        },
        !equalValues(cacheable(form.state.values), cacheable(baselineForEvents.current)),
        href,
      );
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [draftKey, drafts, form, excluded, nonEditing, initial.baseline]);

  const savedElsewhere = useRef(options.onSavedElsewhere);
  useLayoutEffect(() => {
    savedElsewhere.current = options.onSavedElsewhere;
  });
  // Before paint, so a form mounted again never shows its kept draft against what it no longer is.
  useLayoutEffect(() => {
    if (!draftKey || !drafts) return;
    const complete = ({ error: failure, changed, result }: DraftCompletion) => {
      if (failure) {
        setError(failure);
        onError?.(failure);
      } else if (savedElsewhere.current) savedElsewhere.current(result as R, changed);
      else if (!changed) managedForm.reset(defaultValues);
    };
    const unsubscribe = drafts.onCompleted((key, outcome) => {
      if (key !== draftKey || busy.current === identity) return false;
      complete(outcome);
      return true;
    });
    // A submission that ended while no form of this draft was mounted, even between this form's
    // first render and now, is taken in as if it had ended now.
    const missed = drafts.takeCompletion(draftKey);
    if (missed) complete(missed);
    return unsubscribe;
  }, [draftKey, drafts, identity, defaultValues, onError, managedForm]);

  function clearDraft() {
    if (draftKey) drafts?.clear(draftKey);
  }

  function blocked() {
    return Boolean(
      drafts?.protection.locked || busy.current === identity || drafts?.pending(identity),
    );
  }

  /** `onRefused` runs when the submission, let through, sent nothing after all. */
  function start(onRefused?: () => void) {
    busy.current = identity;
    began.current = false;
    void form
      .handleSubmit()
      .catch(() => undefined)
      .finally(() => {
        if (busy.current === identity) busy.current = null;
        if (!began.current) onRefused?.();
      });
  }

  /** Says whether the submission started. */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked()) return false;
    const element = event.currentTarget;
    if (!element.checkValidity()) {
      element.reportValidity();
      return false;
    }
    start();
    return true;
  }

  /**
   * Submits without a form event, as an autosave does: the caller has already judged the values,
   * since there is no element whose validity to report. Says whether the submission started;
   * `onRefused` runs when one that started sent nothing after all, as when an update took the
   * work meanwhile, so an autosave can try again instead of waiting for an edit.
   */
  function submitNow(onRefused?: () => void) {
    if (blocked()) return false;
    start(onRefused);
    return true;
  }

  // A refusal is about the values that caused it: it leaves when they change. A form applied on
  // change already judges each new value, and its refusal arrives with that value.
  const [judgedValues, setJudgedValues] = useState(values);
  if (judgedValues !== values) {
    setJudgedValues(values);
    if (!options.onChange && error) setError('');
  }
  return { form: managedForm, values, dirty, pending, error, submit, submitNow, clearDraft };
}

function emptySubscribe() {
  return () => {};
}
