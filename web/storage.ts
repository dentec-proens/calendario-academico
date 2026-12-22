type StorageName = 'localStorage' | 'sessionStorage';

/**
 * What this browser remembers of how a page was left, never what the application relies on. A
 * private window or blocked site data may refuse the storage, and even reaching for it throws:
 * nothing is remembered then, and the page works the same.
 */
export function readStorage(name: StorageName, key: string): string | null {
  try {
    return window[name].getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(name: StorageName, key: string, value: string): void {
  try {
    window[name].setItem(key, value);
  } catch {
    // Not remembered: see above.
  }
}
