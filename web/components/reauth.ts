import { RECENT_AUTH_ERROR_CODE } from '#src/shared/auth-errors.ts';

export { RECENT_AUTH_ERROR_CODE };

export type ReauthOutcome = 'confirmed' | 'cancelled' | 'unavailable';

export interface ReauthRequest {
  id: number;
  identity: string | null;
  finish: (outcome: ReauthOutcome) => void;
}

let current: ReauthRequest | null = null;
let currentPromise: Promise<ReauthOutcome> | null = null;
let hostIdentity: string | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

export function isRecentAuthError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: unknown }).code === RECENT_AUTH_ERROR_CODE
  );
}

export function setReauthHostIdentity(identity: string | null) {
  hostIdentity = identity;
}

export function subscribeReauth(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    queueMicrotask(() => {
      if (listeners.size === 0) current?.finish('unavailable');
    });
  };
}

export function getReauth() {
  return current;
}

/** Opens the in-place password confirmation dialog when a host is mounted. */
export function requestReauthentication(): Promise<ReauthOutcome> {
  if (listeners.size === 0) return Promise.resolve('unavailable');
  if (current && currentPromise) return currentPromise;
  currentPromise = new Promise<ReauthOutcome>((resolve) => {
    const request: ReauthRequest = {
      id: ++sequence,
      identity: hostIdentity,
      finish(outcome) {
        if (current !== request) return;
        current = null;
        currentPromise = null;
        listeners.forEach((listener) => listener());
        resolve(outcome);
      },
    };
    current = request;
    listeners.forEach((listener) => listener());
  });
  return currentPromise;
}
