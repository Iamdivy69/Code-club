import type { ReactNode } from 'react';
import { cx, percent } from './utils';

export type ProgressTone = 'accent' | 'success' | 'warning' | 'danger' | 'violet';

export interface ProgressBarProps {
  value: number;
  max?: number;
  label: string;
  tone?: ProgressTone;
  showLabel?: boolean;
  showValue?: boolean;
  className?: string;
  'data-testid'?: string;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  tone = 'accent',
  showLabel = false,
  showValue = false,
  className,
  'data-testid': testId,
}: ProgressBarProps) {
  const pct = percent(value, max);
  const now = Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  return (
    <div className={cx('cc-progress', `cc-progress--${tone}`, className)} data-testid={testId}>
      {(showLabel || showValue) && (
        <div className="cc-progress__head" aria-hidden="true">
          {showLabel && <span>{label}</span>}
          {showValue && <span className="cc-progress__value">{Math.round(pct)}%</span>}
        </div>
      )}
      <div
        className="cc-progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={now}
        aria-valuetext={`${Math.round(pct)}%`}
      >
        <span className="cc-progress__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export interface ProgressRingProps {
  value: number;
  max?: number;
  label: string;
  size?: number;
  stroke?: number;
  tone?: ProgressTone;
  children?: ReactNode;
  className?: string;
  'data-testid'?: string;
}

export function ProgressRing({
  value,
  max = 100,
  label,
  size = 96,
  stroke = 8,
  tone = 'accent',
  children,
  className,
  'data-testid': testId,
}: ProgressRingProps) {
  const pct = percent(value, max);
  const now = Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct / 100);
  return (
    <div
      className={cx('cc-ring', `cc-ring--${tone}`, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={now}
      aria-valuetext={`${Math.round(pct)}%`}
      data-testid={testId}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="cc-ring__track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className="cc-ring__fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="cc-ring__label" aria-hidden="true">{children ?? `${Math.round(pct)}%`}</span>
    </div>
  );
}
