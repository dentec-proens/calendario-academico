import type { HTMLAttributes, ReactNode } from 'react';
import { User } from 'lucide-react';
import './person-tag.css';

const paletteSize = 7;

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function avatarToneFor(seed: string, isSelf: boolean): string {
  if (isSelf) return 'self';
  let hash = 0;
  for (let index = 0; index < seed.length; index++) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return String(hash % paletteSize);
}

export function PersonTag({
  name,
  personId,
  isSelf = false,
  label,
  emptyLabel = 'Sem parecerista',
  emptyTone = 'neutral',
  subtitle,
  inline = false,
  emphasis = 'normal',
  infoProps,
  nameProps,
}: {
  name?: string | null;
  personId?: string;
  isSelf?: boolean;
  label?: string;
  emptyLabel?: string;
  emptyTone?: 'neutral' | 'warning';
  subtitle?: ReactNode;
  inline?: boolean;
  emphasis?: 'normal' | 'strong';
  infoProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
  nameProps?: HTMLAttributes<HTMLElement>;
}) {
  const hasPerson = Boolean(name?.trim());
  const displayName = hasPerson ? (label ?? (isSelf ? `${name} (você)` : name!)) : emptyLabel;
  const tone = hasPerson ? avatarToneFor(personId || name!, isSelf) : undefined;
  const stacked = Boolean(subtitle) || Boolean(infoProps);

  const nameClass = [
    'ui-person__name',
    !hasPerson
      ? emptyTone === 'warning'
        ? 'ui-person__name--warning'
        : 'ui-person__name--empty'
      : '',
    nameProps?.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const nameNode =
    emphasis === 'strong' ? (
      <strong {...nameProps} className={nameClass}>
        {displayName}
      </strong>
    ) : (
      <span {...nameProps} className={nameClass}>
        {displayName}
      </span>
    );

  const avatar = hasPerson ? (
    <span className="ui-person__avatar" data-tone={tone} aria-hidden="true">
      {initialsOf(name!)}
    </span>
  ) : (
    <span className="ui-person__avatar ui-person__avatar--empty" aria-hidden="true">
      <User size={inline ? 12 : 13} aria-hidden="true" />
    </span>
  );

  if (inline) {
    return (
      <span className="ui-person ui-person--inline">
        {avatar}
        {nameNode}
      </span>
    );
  }

  return (
    <span className={`ui-person${stacked ? ' ui-person--stacked' : ''}`}>
      {avatar}
      {stacked ? (
        <div
          {...infoProps}
          className={['ui-person__info', infoProps?.className].filter(Boolean).join(' ')}
        >
          {nameNode}
          {subtitle}
        </div>
      ) : (
        nameNode
      )}
    </span>
  );
}
