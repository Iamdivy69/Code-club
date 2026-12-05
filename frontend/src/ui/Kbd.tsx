import type { ReactNode } from 'react';
import { cx } from './utils';

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cx('cc-kbd', className)}>{children}</kbd>;
}
