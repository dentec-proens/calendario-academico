import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The parts of the bar at the top of the window that the pages below fill: `title` says where one
 * is and leads elsewhere, and belongs to the layout; `page` is what the page works with.
 */
export type AppBarRegion = 'title' | 'page';

const AppBarRegions = createContext<Partial<Record<AppBarRegion, HTMLElement | null>>>({});

/** Gives the pages below the parts of the bar, once they are there. */
export const AppBarRegionsProvider = AppBarRegions.Provider;

/**
 * Shows its content in the bar at the top of the window, always in reach while the page scrolls.
 * Nothing is drawn on a page that has no such bar.
 */
export function AppBar({
  region = 'page',
  children,
}: {
  region?: AppBarRegion;
  children: ReactNode;
}) {
  const element = useContext(AppBarRegions)[region];
  return element ? createPortal(children, element) : null;
}
