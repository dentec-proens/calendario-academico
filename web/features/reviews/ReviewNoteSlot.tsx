import { createContext, useContext } from 'react';

/**
 * Where the outcome of an action shows while the calendar stays in view beside the criteria: at
 * the head of the calendar's column, always on screen and over nothing. The bench offers the
 * place while it has one; without it, the page keeps the outcome at its own top.
 */
const ReviewNoteSlot = createContext<((slot: HTMLElement | null) => void) | null>(null);

export const ReviewNoteSlotProvider = ReviewNoteSlot.Provider;
export const useReviewNoteSlot = () => useContext(ReviewNoteSlot);
