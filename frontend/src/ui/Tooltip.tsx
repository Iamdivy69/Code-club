import { cloneElement, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { cx } from './utils';

type TooltipChild = ReactElement<{ 'aria-describedby'?: string }>;

export interface TooltipProps {
  content: ReactNode;
  children: TooltipChild;
  side?: 'top' | 'bottom';
  delay?: number;
  className?: string;
}

let lastTooltipShownAt = 0;

/**
 * Small, supplementary tooltip. The first hover waits (so it does not flash on
 * every pointer pass); once one is open, neighbouring tooltips open instantly.
 */
export function Tooltip({ content, children, side = 'top', delay = 450, className }: TooltipProps) {
  const base = useId().replace(/[^a-zA-Z0-9_-]+/g, '');
  const id = `cc-tooltip-${base}`;
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);

  function clearTimer() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }

  function show() {
    clearTimer();
    const instant = Date.now() - lastTooltipShownAt < 400;
    const wait = instant ? 0 : delay;
    timer.current = window.setTimeout(() => {
      setVisible(true);
      lastTooltipShownAt = Date.now();
    }, wait);
  }

  function hide() {
    clearTimer();
    setVisible(false);
  }

  useEffect(() => () => clearTimer(), []);

  const existingDescription = children.props['aria-describedby'];
  const describedBy = visible
    ? [existingDescription, id].filter(Boolean).join(' ')
    : existingDescription;

  return (
    <span
      ref={anchor}
      className={cx('cc-tooltip-anchor', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === 'Escape') hide();
      }}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      {visible && (
        <span role="tooltip" id={id} className={cx('cc-tooltip', `cc-tooltip--${side}`)}>
          {content}
        </span>
      )}
    </span>
  );
}
