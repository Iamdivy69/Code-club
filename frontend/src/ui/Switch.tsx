import { useId } from 'react';
import type { ReactNode } from 'react';
import { cx } from './utils';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  'data-testid'?: string;
}

/** Role="switch" on a native button: Space/Enter work without extra handlers. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  hint,
  disabled,
  id,
  name,
  className,
  'data-testid': testId,
}: SwitchProps) {
  const generated = useId();
  const switchId = id ?? `cc-switch-${generated.replace(/[^a-zA-Z0-9_-]+/g, '')}`;
  const labelId = `${switchId}-label`;
  const hintId = hint ? `${switchId}-hint` : undefined;
  return (
    <div className={cx('cc-switch-field', className)}>
      <button
        type="button"
        id={switchId}
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        disabled={disabled}
        className="cc-switch"
        onClick={() => onCheckedChange(!checked)}
        data-testid={testId}
      >
        <span className="cc-switch__thumb" aria-hidden="true" />
      </button>
      <label htmlFor={switchId} id={labelId} className="cc-switch__label">{label}</label>
      {name && <input type="hidden" name={name} value={checked ? 'true' : 'false'} disabled={disabled} />}
      {hint && <span className="cc-field__hint cc-switch__hint" id={hintId}>{hint}</span>}
    </div>
  );
}
