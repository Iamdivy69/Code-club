import { useId } from 'react';
import type { ReactNode } from 'react';

export interface FieldMeta {
  /** Optional explicit id. Generated when omitted. */
  id?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  hideLabel?: boolean;
}

export function useField({ id, label, hint, error, required, hideLabel }: FieldMeta) {
  const generated = useId().replace(/[^a-zA-Z0-9_-]+/g, '');
  const fieldId = id ?? `cc-field-${generated}`;
  const labelId = label ? `${fieldId}-label` : undefined;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return {
    id: fieldId,
    labelId,
    hintId,
    errorId,
    describedBy,
    invalid: Boolean(error),
    required: Boolean(required),
    hasLabel: Boolean(label),
    hideLabel: Boolean(hideLabel),
  };
}

export function FieldLabel({
  htmlFor,
  id,
  required,
  hidden,
  children,
}: {
  htmlFor: string;
  id?: string;
  required?: boolean;
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} id={id} className={hidden ? 'sr-only' : 'cc-field__label'}>
      {children}
      {required && <span className="cc-field__required" aria-hidden="true">*</span>}
    </label>
  );
}

export function FieldMessages({
  hint,
  error,
  hintId,
  errorId,
}: {
  hint?: ReactNode;
  error?: ReactNode;
  hintId?: string;
  errorId?: string;
}) {
  return (
    <>
      {hint && <span className="cc-field__hint" id={hintId}>{hint}</span>}
      {error && <span className="cc-field__error" id={errorId} role="alert">{error}</span>}
    </>
  );
}
