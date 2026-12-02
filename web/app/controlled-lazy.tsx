import { useState, useSyncExternalStore, type ComponentType } from 'react';
import { CatchBoundary } from '@tanstack/react-router';
import { Button } from '../components/ui/Button.tsx';
import { LoadingIndicator } from '../components/ui/LoadingIndicator.tsx';
import { Notice } from '../components/ui/Notice.tsx';
import { UnavailablePage, unavailableRecord } from './errors.tsx';

export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super('Não foi possível carregar os arquivos desta página.', { cause });
    this.name = 'ChunkLoadError';
  }
}

type Resource<T> =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; Component: ComponentType<T> }
  | { status: 'error'; error: ChunkLoadError };

const waiting = { status: 'loading' } as const;

/**
 * A page loaded on demand that never suspends: React holds back the content of a boundary that
 * showed its fallback for 300 ms, even when the files arrive at once, so the page shows the shared
 * indicator itself and reveals the content as soon as it loads. The router starts the load through
 * `preload` when the destination is intended, without waiting for it.
 *
 * No reload and no cache-busting: a new attempt retries the original import URL.
 */
export function controlledLazy<T extends object>(
  load: () => Promise<{ default: ComponentType<T> }>,
  label = 'Carregando página…',
) {
  let failedStylesheet: string | undefined;
  let resource: Resource<T> = { status: 'idle' };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  // Loading states share one snapshot, so starting the load while rendering changes nothing.
  const snapshot = () =>
    resource.status === 'ready' || resource.status === 'error' ? resource : waiting;
  function settle(next: Resource<T>) {
    resource = next;
    listeners.forEach((listener) => listener());
  }
  function start() {
    if (resource.status !== 'idle') return;
    resource = { status: 'loading' };
    void (async () => {
      try {
        if (failedStylesheet) {
          await retryStylesheet(failedStylesheet);
          failedStylesheet = undefined;
        }
        settle({ status: 'ready', Component: (await load()).default });
      } catch (cause) {
        if (cause instanceof Error && cause.message.startsWith('Unable to preload CSS for '))
          failedStylesheet = cause.message.slice('Unable to preload CSS for '.length);
        // A load nobody is showing fails silently; the page retries it when it opens.
        settle(
          listeners.size
            ? { status: 'error', error: new ChunkLoadError(cause) }
            : { status: 'idle' },
        );
      }
    })();
  }
  function Loaded(props: T) {
    const current = useSyncExternalStore(subscribe, snapshot);
    if (current.status === 'error') throw current.error;
    if (current.status === 'ready') return <current.Component {...props} />;
    start();
    return <LoadingIndicator layout="overlay" label={label} />;
  }
  function ControlledPage(props: T) {
    const [attempt, setAttempt] = useState(0);
    return (
      <CatchBoundary
        getResetKey={() => attempt}
        errorComponent={({ error }) =>
          unavailableRecord(error) ? (
            <UnavailablePage />
          ) : (
            <section className="panel">
              <h2>Não foi possível abrir esta página</h2>
              <Notice tone="warning" announce="assertive">
                {error instanceof ChunkLoadError
                  ? 'Falha ao carregar os arquivos. Seu trabalho permanece nesta aba. Verifique a conexão e tente novamente; se a falha persistir, resolva os preenchimentos antes de atualizar o portal.'
                  : 'Ocorreu um erro nesta tela. Use os controles de recuperação para continuar.'}
              </Notice>
              <Button
                type="button"
                onClick={() => {
                  if (error instanceof ChunkLoadError)
                    window.dispatchEvent(new Event('portal:chunk-error'));
                  if (resource.status === 'error') resource = { status: 'idle' };
                  setAttempt((current) => current + 1);
                }}
              >
                Tentar novamente
              </Button>
            </section>
          )
        }
        onCatch={(error) => {
          if (error instanceof ChunkLoadError)
            window.dispatchEvent(new Event('portal:chunk-error'));
        }}
      >
        <Loaded {...props} />
      </CatchBoundary>
    );
  }
  /** The router calls this for an intended or opening route; returning nothing keeps it going. */
  ControlledPage.preload = (): Promise<void> | undefined => {
    start();
    return undefined;
  };
  return ControlledPage;
}

/** Vite remembers failed CSS preloads. Retry that exact same-origin asset before JS. */
function retryStylesheet(href: string) {
  const url = new URL(href, window.location.origin);
  if (
    url.origin !== window.location.origin ||
    !url.pathname.startsWith('/assets/') ||
    !url.pathname.endsWith('.css')
  )
    return Promise.reject(new Error('Não foi possível recuperar o estilo da página.'));
  return new Promise<void>((resolve, reject) => {
    document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
      if (link.href === url.href && !link.sheet) link.remove();
    });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url.href;
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      reject(new Error('Não foi possível recuperar o estilo da página.'));
    };
    document.head.append(link);
  });
}
