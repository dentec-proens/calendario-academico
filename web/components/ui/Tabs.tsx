import type { ReactNode } from 'react';

export interface TabItem<Value extends string> {
  value: Value;
  label: string;
}

const tabId = (id: string, value: string) => `${id}-tab-${value}`;
const panelId = (id: string) => `${id}-panel`;

interface TabListProps<Value extends string> {
  /** Prefix of the tab and panel ids. */
  id: string;
  /** Names the tab list for assistive technology. */
  label: string;
  tabs: readonly TabItem<Value>[];
  selected: Value;
  onSelect: (value: Value) => void;
}

/**
 * The tabs of a `TabPanel` with the same `id`, wherever the page shows them. Only the selected tab
 * is in the tab order; the arrows, Home and End move between tabs and select them, as the review
 * queue does.
 */
export function TabList<Value extends string>({
  id,
  label,
  tabs,
  selected,
  onSelect,
}: TabListProps<Value>) {
  return (
    <div
      className="ui-tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => {
        // The URL may update asynchronously: a quick second press starts from the focused tab.
        const focused = (event.target as HTMLElement).id;
        const index = tabs.findIndex((tab) => tabId(id, tab.value) === focused);
        const target = {
          ArrowRight: index + 1,
          ArrowLeft: index - 1,
          Home: 0,
          End: tabs.length - 1,
        }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        const next = tabs[(target + tabs.length) % tabs.length]!.value;
        onSelect(next);
        document.getElementById(tabId(id, next))?.focus();
      }}
    >
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          id={tabId(id, tab.value)}
          tabIndex={tab.value === selected ? 0 : -1}
          aria-selected={tab.value === selected}
          aria-controls={panelId(id)}
          onClick={() => onSelect(tab.value)}
        >
          {/* Reserves the bold width, so selecting a tab does not move its neighbors. */}
          <span className="ui-tab-label" data-label={tab.label}>
            {tab.label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** What the selected tab of the `TabList` with the same `id` shows. */
export function TabPanel({
  id,
  selected,
  children,
}: {
  id: string;
  selected: string;
  children: ReactNode;
}) {
  return (
    <div id={panelId(id)} role="tabpanel" aria-labelledby={tabId(id, selected)}>
      {children}
    </div>
  );
}

/** Tabs that select what one panel shows, the tabs right above their panel. */
export function Tabs<Value extends string>({
  children,
  ...list
}: TabListProps<Value> & {
  /** The selected tab's panel. */
  children: ReactNode;
}) {
  return (
    <>
      <TabList {...list} />
      <TabPanel id={list.id} selected={list.selected}>
        {children}
      </TabPanel>
    </>
  );
}
