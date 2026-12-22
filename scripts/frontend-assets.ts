import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const historyPath = '/asset-history.json';
const assetPath = /^\/assets\/[\w.-]+\.(?:js|mjs|css|woff2?|ttf|png|svg|ico|webp|jpe?g|wasm)$/;
const maxFile = 16 * 1024 * 1024;
const maxTotal = 256 * 1024 * 1024;
/**
 * How long a file stays published after a release leaves it out: the time an open tab has to load
 * what its version still needs. An older tab is told that the file is gone, and has to be reloaded.
 */
const retentionMs = 20 * 24 * 60 * 60_000;
/** Enough to spread the wait for each file, few enough not to look like an attack on the portal. */
const simultaneousDownloads = 8;
/** `retiredAt` is when a release left the file out; the files of the release itself have none. */
type Asset = { path: string; sha256: string; size: number; retiredAt?: string };
type History = { schemaVersion: 1; assets: Asset[] };
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function parseHistory(value: unknown): History {
  if (
    !value ||
    typeof value !== 'object' ||
    !('schemaVersion' in value) ||
    value.schemaVersion !== 1 ||
    !('assets' in value) ||
    !Array.isArray(value.assets) ||
    !value.assets.length ||
    value.assets.length > 10_000
  )
    throw Error('Inventário de arquivos do frontend inválido.');
  const paths = new Set<string>();
  let size = 0;
  for (const asset of value.assets as unknown[]) {
    if (
      !asset ||
      typeof asset !== 'object' ||
      !('path' in asset) ||
      typeof asset.path !== 'string' ||
      !assetPath.test(asset.path) ||
      paths.has(asset.path) ||
      !('sha256' in asset) ||
      typeof asset.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(asset.sha256) ||
      !('size' in asset) ||
      typeof asset.size !== 'number' ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      asset.size > maxFile ||
      ('retiredAt' in asset &&
        (typeof asset.retiredAt !== 'string' || Number.isNaN(Date.parse(asset.retiredAt))))
    )
      throw Error('Arquivo inválido no inventário do frontend.');
    paths.add(asset.path);
    size += asset.size;
  }
  if (size > maxTotal) throw Error('O histórico do frontend excedeu o limite de retenção.');
  return value as History;
}

async function limitedBytes(response: Response, limit: number) {
  if (!response.body) throw Error('Resposta vazia ao preservar o frontend.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw Error('Resposta excessiva ao preservar o frontend.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Adds to a build the files of earlier releases that open tabs may still ask for, read from the
 * published portal, and writes the inventory the next release reads. A file counts its retention
 * from the first release without it, and stops counting if a later one brings it back. Only public
 * build assets are inherited; HTML, version discovery and user data never are.
 */
export async function retainFrontendAssets(
  directory: string,
  previous?: { origin: string; fetcher?: typeof fetch },
  now = Date.now(),
) {
  const assets = new Map<string, Asset>();
  for (const filename of await readdir(join(directory, 'assets'))) {
    const path = '/assets/' + filename;
    if (!assetPath.test(path)) throw Error(`Arquivo de build sem contrato de retenção: ${path}`);
    const bytes = await readFile(join(directory, path.slice(1)));
    assets.set(path, { path, size: bytes.length, sha256: digest(bytes) });
  }
  if (previous) {
    const { origin } = new URL(previous.origin);
    const fetcher = previous.fetcher ?? fetch;
    const request = (path: string) =>
      fetcher(origin + path, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
    const response = await request(historyPath);
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
      throw Error(`Inventário do frontend anterior indisponível (${response.status}).`);
    const inherited: Asset[] = [];
    for (const asset of parseHistory(
      JSON.parse((await limitedBytes(response, 4 * 1024 * 1024)).toString()),
    ).assets) {
      const built = assets.get(asset.path);
      if (built) {
        assertSame(asset, built);
        continue;
      }
      const retiredAt = asset.retiredAt ?? new Date(now).toISOString();
      if (now - Date.parse(retiredAt) < retentionMs) inherited.push({ ...asset, retiredAt });
    }
    await eachAtOnce(inherited, simultaneousDownloads, async (asset) => {
      const file = await request(asset.path);
      if (!file.ok) throw Error(`Não foi possível preservar ${asset.path} (${file.status}).`);
      const bytes = await limitedBytes(file, maxFile);
      assertSame(asset, { size: bytes.length, sha256: digest(bytes) });
      await writeFile(join(directory, asset.path.slice(1)), bytes);
      assets.set(asset.path, asset);
    });
  }
  const history: History = {
    schemaVersion: 1,
    assets: [...assets.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
  parseHistory(history);
  await writeFile(join(directory, historyPath.slice(1)), JSON.stringify(history));
}

/** The name of a file carries its content: the same name with other bytes is never published. */
function assertSame(asset: Asset, found: Pick<Asset, 'size' | 'sha256'>) {
  if (found.size !== asset.size || found.sha256 !== asset.sha256)
    throw Error(`Integridade divergente ao preservar ${asset.path}.`);
}

/** Works through the items, `limit` at once. A failure ends the queue, so the others stop too. */
async function eachAtOnce<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  // Leaving the loop by an error closes a generator, which an array iterator would not do.
  const queue = (function* () {
    yield* items;
  })();
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const item of queue) await work(item);
    }),
  );
}

export function frontendAssets(previousOrigin?: string): Plugin {
  let directory: string;
  return {
    name: 'portal-frontend-assets',
    apply: 'build',
    configResolved(config) {
      directory = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      await retainFrontendAssets(
        directory,
        previousOrigin ? { origin: previousOrigin } : undefined,
      );
    },
  };
}
