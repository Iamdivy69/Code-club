import { forwardRef } from 'react';
import type { TextareaHTMLAttributes } from 'react';
import { FieldLabel, FieldMessages, useField } from './Field';
import type { FieldMeta } from './Field';
import { cx } from './utils';

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>, FieldMeta {}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, required, hideLabel, className, id, rows = 4,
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
      <textarea
        {...rest}
        ref={ref}
        id={field.id}
        rows={rows}
        className="cc-textarea"
        required={field.required}
        aria-invalid={field.invalid || ariaInvalid || undefined}
        aria-describedby={cx(field.describedBy, ariaDescribedBy) || undefined}
      />
      <FieldMessages hint={hint} error={error} hintId={field.hintId} errorId={field.errorId} />
    </div>
  );
});
