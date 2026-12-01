import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** The release a person reads on a printed copy: the package version and the short commit. */
export function portalVersion(
  version: string,
  commit = process.env.VERCEL_GIT_COMMIT_SHA || currentCommit(),
) {
  return commit ? `${version} (${commit.slice(0, 7)})` : version;
}

function currentCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return '';
  }
}

const packageVersion = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

/** One identity per build invocation, including direct Vite builds. */
export function frontendVersion(): Plugin {
  let buildId: string;
  return {
    name: 'portal-frontend-version',
    config(_config, environment) {
      buildId = environment.command === 'build' ? randomUUID() : '';
      return {
        define: {
          __PORTAL_BUILD_ID__: JSON.stringify(buildId),
          __PORTAL_VERSION__: JSON.stringify(portalVersion(packageVersion)),
        },
      };
    },
    generateBundle(_options, bundle) {
      if (!buildId) throw new Error('Missing frontend build identity');
      const encoded = JSON.stringify({ schemaVersion: 1, buildId });
      if (
        !Object.values(bundle).some((item) => item.type === 'chunk' && item.code.includes(buildId))
      )
        throw new Error('Client is missing the frontend build identity');
      if (bundle['version.json']) throw new Error('Duplicate frontend manifest');
      this.emitFile({ type: 'asset', fileName: 'version.json', source: encoded });
    },
  };
}
