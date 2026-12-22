import { performance } from 'node:perf_hooks';
import { legacySecret, passwordCrypto } from '../convex/authCrypto.ts';

// Synthetic inputs only; this measures local Node, never a Convex deployment.
const password = 'synthetic-benchmark-password';
const iterations = 5;
async function mean(work: () => Promise<unknown>) {
  const started = performance.now();
  for (let i = 0; i < iterations; i++) await work();
  return (performance.now() - started) / iterations;
}
// Any well-formed v1 secret costs the same derivation, whether or not it matches.
const legacy = legacySecret('0123456789abcdef'.repeat(2), '0'.repeat(128));
const v1VerifyMeanMs = await mean(() => passwordCrypto.verifySecret(password, legacy));
const v2HashMeanMs = await mean(() => passwordCrypto.hashSecret(password));
const secret = await passwordCrypto.hashSecret(password);
const v2VerifyMeanMs = await mean(() => passwordCrypto.verifySecret(password, secret));
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      iterations,
      v1VerifyMeanMs,
      v2HashMeanMs,
      v2VerifyMeanMs,
    },
    null,
    2,
  ),
);
