import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { FieldLabel, FieldMessages, useField } from './Field';
import type { FieldMeta } from './Field';
import { cx } from './utils';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size'>, FieldMeta {
  /** Optional icon rendered inside the field, before the text. */
  icon?: ReactNode;
  inputSize?: 'sm' | 'md';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, required, hideLabel, icon, inputSize = 'md', className, id,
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
      <span className={cx('cc-input-wrap', Boolean(icon) && 'cc-input-wrap--icon', `cc-input-wrap--${inputSize}`)}>
        {icon && <span className="cc-input-wrap__icon" aria-hidden="true">{icon}</span>}
        <input
          {...rest}
          ref={ref}
          id={field.id}
          className="cc-input"
          required={field.required}
          aria-invalid={field.invalid || ariaInvalid || undefined}
          aria-describedby={cx(field.describedBy, ariaDescribedBy) || undefined}
        />
      </span>
      <FieldMessages hint={hint} error={error} hintId={field.hintId} errorId={field.errorId} />
    </div>
  );
});
