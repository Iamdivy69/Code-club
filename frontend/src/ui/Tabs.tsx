import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cx, domId } from './utils';

export interface TabItem {
  id: string;
  label: ReactNode;
  content?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  value?: string;
  defaultValue?: string;
  onChange?(id: string): void;
  ariaLabel: string;
  variant?: 'underline' | 'pill';
  className?: string;
  panelClassName?: string;
  'data-testid'?: string;
}

/**
 * Roving-tabindex tablist with automatic activation. Panels are only rendered
 * for the selected tab, and the tab/panel ids are derived from a stable base.
 */
export function Tabs({
  items,
  value,
  defaultValue,
  onChange,
  ariaLabel,
  variant = 'underline',
  className,
  panelClassName,
  'data-testid': testId,
}: TabsProps) {
  const base = domId(useId());
  const [internal, setInternal] = useState(defaultValue ?? items[0]?.id ?? '');
  const selected = value ?? internal;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const active = items.find((item) => item.id === selected && !item.disabled)
    ?? items.find((item) => !item.disabled) ?? items[0];

  function select(id: string, focus = false) {
    if (value === undefined) setInternal(id);
    onChange?.(id);
    if (focus) refs.current[id]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const enabled = items.filter((item) => !item.disabled);
    const index = enabled.findIndex((item) => item.id === active?.id);
    if (!enabled.length) return;
    let next: TabItem | undefined;
    if (event.key === 'ArrowRight') next = enabled[(index + 1) % enabled.length];
    else if (event.key === 'ArrowLeft') next = enabled[(index - 1 + enabled.length) % enabled.length];
    else if (event.key === 'Home') next = enabled[0];
    else if (event.key === 'End') next = enabled[enabled.length - 1];
    if (!next) return;
    event.preventDefault();
    select(next.id, true);
  }

  return (
    <div className={cx('cc-tabs', `cc-tabs--${variant}`, className)} data-testid={testId}>
      <div className="cc-tabs__list" role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown}>
        {items.map((item) => {
          const isActive = item.id === active?.id;
          return (
            <button
              key={item.id}
              ref={(node) => { refs.current[item.id] = node; }}
              type="button"
              role="tab"
              id={`${base}-tab-${domId(item.id)}`}
              aria-selected={isActive}
              aria-controls={isActive && active?.content !== undefined ? `${base}-panel-${domId(active.id)}` : undefined}
              tabIndex={isActive ? 0 : -1}
              disabled={item.disabled}
              className={cx('cc-tab', isActive && 'cc-tab--active')}
              onClick={() => select(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {active?.content !== undefined && (
        <div
          role="tabpanel"
          id={`${base}-panel-${domId(active.id)}`}
          aria-labelledby={`${base}-tab-${domId(active.id)}`}
          tabIndex={0}
          className={cx('cc-tabs__panel', panelClassName)}
        >
          {active.content}
        </div>
      )}
    </div>
  );
}
