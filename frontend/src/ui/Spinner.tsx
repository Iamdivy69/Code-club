import { Loader2 } from 'lucide-react';
import { cx } from './utils';

export function Spinner({ size = 18, label = 'Loading', className }: { size?: number; label?: string; className?: string }) {
  return (
    <span className={cx('cc-spinner', className)} role="status" aria-label={label}>
      <Loader2 size={size} className="cc-spin" aria-hidden="true" />
    </span>
  );
}
