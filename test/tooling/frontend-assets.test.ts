import { afterEach, expect, test } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { retainFrontendAssets } from '../../scripts/frontend-assets.ts';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});
async function build(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), 'frontend-assets-'));
  directories.push(directory);
  await mkdir(join(directory, 'assets'));
  for (const [path, bytes] of Object.entries(files)) await writeFile(join(directory, path), bytes);
  return directory;
}
function previous(directory: string, replace?: (path: string, bytes: Buffer) => Buffer) {
  return {
    origin: 'https://previous.invalid',
    fetcher: (async (input, init) => {
      expect(init?.redirect).toBe('error');
      const url = new URL(input instanceof Request ? input.url : input);
      expect(url.origin).toBe('https://previous.invalid');
      const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      try {
        const bytes = await readFile(join(directory, path));
        return new Response(new Uint8Array(replace ? replace(path, bytes) : bytes), {
          headers: { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'text/plain' },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    }) satisfies typeof fetch,
  };
}

const day = 24 * 60 * 60_000;
const start = Date.parse('2027-01-01T12:00:00Z');
const published = async (directory: string) =>
  (await readdir(join(directory, 'assets'))).map((name) => name.replace(/\.js$/, '')).sort();
/** Publishes a release with these files after the one in `from`, `days` from the start. */
async function release(names: string[], days: number, from?: string) {
  const directory = await build(
    Object.fromEntries(names.map((name) => [`assets/${name}.js`, `content of ${name}`])),
  );
  await retainFrontendAssets(directory, from ? previous(from) : undefined, start + days * day);
  return directory;
}

test('a file stays for 20 days after the release that leaves it out, whatever comes between', async () => {
  const a = await release(['page-A', 'shared'], 0);
  // Published for long, it counts from when it was left out, not from when it was first built.
  const b = await release(['page-B', 'shared'], 100, a);
  expect(await published(b)).toEqual(['page-A', 'page-B', 'shared']);
  const c = await release(['page-C', 'shared'], 110, b);
  expect(await published(c)).toEqual(['page-A', 'page-B', 'page-C', 'shared']);
  expect(await readFile(join(c, 'assets/page-A.js'), 'utf8')).toBe('content of page-A');
  const d = await release(['page-C', 'shared'], 119.9, c);
  expect(await published(d)).toContain('page-A');
  const e = await release(['page-C', 'shared'], 120, d);
  expect(await published(e)).toEqual(['page-B', 'page-C', 'shared']);
});

test('a file that a release brings back stops counting its days', async () => {
  const a = await release(['page-A'], 0);
  const b = await release(['page-B'], 1, a);
  const c = await release(['page-A'], 15, b);
  // Left out again, it has 20 days from now on, not from the first time.
  const d = await release(['page-D'], 30, c);
  expect(await published(d)).toEqual(['page-A', 'page-B', 'page-D']);
  const e = await release(['page-D'], 49, d);
  expect(await published(e)).toEqual(['page-A', 'page-D']);
});

test('HTML and version discovery are never inherited', async () => {
  const a = await build({
    'index.html': 'old a',
    'version.json': '{"buildId":"a"}',
    'assets/index-A.js': 'old a',
  });
  await retainFrontendAssets(a);
  const b = await build({
    'index.html': 'new b',
    'version.json': '{"buildId":"b"}',
    'assets/index-B.js': 'new b',
  });
  await retainFrontendAssets(b, previous(a));
  expect(await readFile(join(b, 'index.html'), 'utf8')).toBe('new b');
  expect(await readFile(join(b, 'version.json'), 'utf8')).toBe('{"buildId":"b"}');
});

test('old files download several at once, up to a limit, and a failure stops the queue', async () => {
  const names = Array.from({ length: 60 }, (_, index) => `page-${index}`);
  const a = await release(names, 0);
  for (const fails of [false, true]) {
    const { origin, fetcher } = previous(a);
    let requested = 0;
    let running = 0;
    let most = 0;
    const b = await build({ 'assets/index-B.js': 'new b' });
    const retained = retainFrontendAssets(b, {
      origin,
      fetcher: async (input, init) => {
        requested += 1;
        // A single failure: the downloads that go well must stop too.
        const failed = fails && requested === 11;
        running += 1;
        most = Math.max(most, running);
        await new Promise((done) => setTimeout(done, 2));
        running -= 1;
        return failed ? new Response(null, { status: 503 }) : fetcher(input, init);
      },
    });
    if (fails) {
      await expect(retained).rejects.toThrow(/503/);
      await new Promise((done) => setTimeout(done, 50));
      expect(requested).toBeLessThan(names.length);
    } else {
      await retained;
      expect(await published(b)).toHaveLength(names.length + 1);
      expect(most).toBe(8);
    }
  }
});

test('unavailable or corrupt old assets abort the build instead of dropping an older version', async () => {
  const a = await build({ 'assets/index-AAAAAAAA.js': 'old a' });
  await retainFrontendAssets(a);
  for (const corrupt of [true, false]) {
    const b = await build({ 'assets/index-B.js': 'new b' });
    if (!corrupt) await rm(join(a, 'assets/index-AAAAAAAA.js'));
    await expect(
      retainFrontendAssets(
        b,
        previous(a, (path, bytes) => (path.endsWith('.js') ? Buffer.from('corrupted') : bytes)),
      ),
    ).rejects.toThrow(corrupt ? /Integridade/ : /404/);
    await expect(readFile(join(b, 'asset-history.json'))).rejects.toThrow();
  }
});

test('an asset name collision and untrusted manifest paths cannot replace the new build', async () => {
  const a = await build({ 'assets/shared-HASH.js': 'old a' });
  await retainFrontendAssets(a);
  const b = await build({ 'assets/shared-HASH.js': 'different b' });
  await expect(retainFrontendAssets(b, previous(a))).rejects.toThrow(/Integridade/);
  await writeFile(
    join(a, 'asset-history.json'),
    JSON.stringify({
      schemaVersion: 1,
      assets: [{ path: '/assets/../../index.html', size: 5, sha256: 'a'.repeat(64) }],
    }),
  );
  await expect(retainFrontendAssets(b, previous(a))).rejects.toThrow(/inválido/);
  await writeFile(
    join(a, 'asset-history.json'),
    JSON.stringify({
      schemaVersion: 1,
      assets: [{ path: '/assets/old.js', size: 5, sha256: 'a'.repeat(64), retiredAt: 'ontem' }],
    }),
  );
  await expect(retainFrontendAssets(b, previous(a))).rejects.toThrow(/inválido/);
  expect(await readFile(join(b, 'assets/shared-HASH.js'), 'utf8')).toBe('different b');
});

test('a missing, failed or replaced inventory is not accepted as an empty history', async () => {
  const b = await build({ 'assets/index-B.js': 'new b' });
  for (const status of [200, 403, 404, 500])
    await expect(
      retainFrontendAssets(b, {
        origin: 'https://previous.invalid',
        fetcher: async () => new Response('<html>Login</html>', { status }),
      }),
    ).rejects.toThrow(/indisponível/);
});
