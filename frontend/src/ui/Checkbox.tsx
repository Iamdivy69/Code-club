import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useField } from './Field';
import type { FieldMeta } from './Field';
import { cx } from './utils';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'>, FieldMeta {
  label: ReactNode;
}

/**
 * Native checkbox with a custom visual. The input keeps its semantics and focus
 * behaviour; the 44px row is the touch target.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, error, hideLabel, className, id, required, ...rest },
  ref,
) {
  const field = useField({ id, label, hint, error, required, hideLabel });
  return (
    <div className={cx('cc-check-field', className)}>
      <label className="cc-check">
        <input
          {...rest}
          ref={ref}
          id={field.id}
          type="checkbox"
          className="cc-check__input"
          required={field.required}
          aria-invalid={field.invalid || undefined}
          aria-describedby={field.describedBy}
        />
        <span className="cc-check__box" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
        <span className="cc-check__text">{label}</span>
      </label>
      {hint && <span className="cc-field__hint cc-check-field__hint" id={field.hintId}>{hint}</span>}
      {error && <span className="cc-field__error cc-check-field__hint" id={field.errorId} role="alert">{error}</span>}
    </div>
  );
});
