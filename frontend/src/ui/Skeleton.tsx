import type { CSSProperties } from 'react';
import { cx } from './utils';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  radius?: 'xs' | 'sm' | 'md' | 'full';
  className?: string;
  style?: CSSProperties;
}

export function Skeleton({ width = '100%', height = 14, radius = 'sm', className, style }: SkeletonProps) {
  return (
    <span
      className={cx('cc-skeleton', `cc-skeleton--${radius}`, className)}
      style={{ width, height, ...style }}
      aria-hidden="true"
    />
  );
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span className={cx('cc-skeleton-text', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} width={index === lines - 1 ? '62%' : '100%'} height={12} />
      ))}
    </span>
  );
}
