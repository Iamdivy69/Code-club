import { forwardRef } from 'react';
import type { ReactNode, SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { FieldLabel, FieldMessages, useField } from './Field';
import type { FieldMeta } from './Field';
import { cx } from './utils';

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'>, FieldMeta {
  children: ReactNode;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, required, hideLabel, className, id, children,
    'aria-invalid': ariaInvalid, 'aria-describedby': ariaDescribedBy, ...rest },
  ref,
) {
  const field = useField({ id, label, hint, error, required, hideLabel });
  return (
    <div className={cx('cc-field', className)}>
      {field.hasLabel && (
        <FieldLabel htmlFor={field.id} id={field.labelId} required={field.required} hidden={field.hideLabel}>
          {label}
        </FieldLabel>
      )}
      <span className="cc-select-wrap">
        <select
          {...rest}
          ref={ref}
          id={field.id}
          className="cc-select"
          required={field.required}
          aria-invalid={field.invalid || ariaInvalid || undefined}
          aria-describedby={cx(field.describedBy, ariaDescribedBy) || undefined}
        >
          {children}
        </select>
        <ChevronDown className="cc-select-wrap__chevron" size={16} aria-hidden="true" />
      </span>
      <FieldMessages hint={hint} error={error} hintId={field.hintId} errorId={field.errorId} />
    </div>
  );
});
