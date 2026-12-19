import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const AppBarSlot = createContext<HTMLElement | null>(null);

/** Gives the pages below the place in the bar at the top of the window, once it is there. */
export const AppBarSlotProvider = AppBarSlot.Provider;

/**
 * What a page that takes the whole window works with, shown in the bar at its top: where it is, its
 * parts and its decisions, always in reach while the page scrolls. Nothing is drawn on a page that
 * has no such bar.
 */
export function AppBar({ children }: { children: ReactNode }) {
  const slot = useContext(AppBarSlot);
  return slot ? createPortal(children, slot) : null;
}
