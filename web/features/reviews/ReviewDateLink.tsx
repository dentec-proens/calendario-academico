import { createContext, useContext } from 'react';

/**
 * The way from a date written in the list of a criterion to that date on the calendar beside it:
 * given what a line shows of a date, what takes the calendar there, or nothing when the calendar
 * has no such date in reach (a narrow window keeps it closed above the list).
 */
export type DateLink = (written: WrittenDate) => (() => void) | undefined;

/** A date as a line of a criterion writes it: its range and, when the line knows them, which date. */
export type WrittenDate = { start: string; end: string; name?: string; internal?: boolean };

const DateLinkContext = createContext<DateLink | null>(null);

export const DateLinkProvider = DateLinkContext.Provider;
export const useDateLink = () => useContext(DateLinkContext);
