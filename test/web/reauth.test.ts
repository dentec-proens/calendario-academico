import assert from 'node:assert/strict';
import { afterEach, test } from 'vitest';
import {
  RECENT_AUTH_ERROR_CODE,
  getReauth,
  isRecentAuthError,
  requestReauthentication,
  setReauthHostIdentity,
  subscribeReauth,
} from '../../web/components/reauth';

afterEach(() => {
  getReauth()?.finish('cancelled');
  setReauthHostIdentity(null);
});

test('isRecentAuthError matches only the structured recent-auth code', () => {
  assert.equal(isRecentAuthError({ code: RECENT_AUTH_ERROR_CODE }), true);
  assert.equal(isRecentAuthError({ code: 'OTHER' }), false);
  assert.equal(isRecentAuthError(new Error('autenticação recente')), false);
  assert.equal(isRecentAuthError(null), false);
});

test('requestReauthentication returns unavailable when no host is mounted', async () => {
  assert.equal(await requestReauthentication(), 'unavailable');
});

test('concurrent requests share one prompt and preserve the host identity', async () => {
  setReauthHostIdentity('user:admin');
  const unsubscribe = subscribeReauth(() => {});
  try {
    const first = requestReauthentication();
    const second = requestReauthentication();
    const pending = getReauth();
    assert.ok(pending);
    assert.equal(pending.identity, 'user:admin');
    pending.finish('confirmed');
    assert.deepEqual(await Promise.all([first, second]), ['confirmed', 'confirmed']);
    assert.equal(getReauth(), null);
  } finally {
    unsubscribe();
  }
});

test('unmounting the last listener resolves an unresolved prompt as unavailable', async () => {
  const unsubscribe = subscribeReauth(() => {});
  const pending = requestReauthentication();
  assert.ok(getReauth());
  unsubscribe();
  assert.equal(await pending, 'unavailable');
  assert.equal(getReauth(), null);
});
