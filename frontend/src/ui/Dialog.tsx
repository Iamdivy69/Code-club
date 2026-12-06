import { useId } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { useNativeDialog } from './hooks';
import { cx } from './utils';

export interface DialogProps {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  dismissible?: boolean;
  className?: string;
  bodyClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  'data-testid'?: string;
}

/** Centered modal. Modals keep a centered origin; the entrance is a small fade + scale. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  className,
  bodyClassName,
  initialFocusRef,
  'data-testid': testId,
}: DialogProps) {
  const base = useId().replace(/[^a-zA-Z0-9_-]+/g, '');
  const titleId = `cc-dialog-title-${base}`;
  const descriptionId = description ? `cc-dialog-description-${base}` : undefined;
  const dialog = useNativeDialog({ open, onClose, dismissible, initialFocusRef });

  if (typeof document === 'undefined') return null;
  return createPortal(
    <dialog
      ref={dialog.ref}
      className={cx('cc-dialog', `cc-dialog--${size}`, className)}
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-closing={dialog.closing || undefined}
      data-testid={testId}
      onCancel={dialog.onCancel}
      onPointerDown={dialog.onBackdropDown}
      onClick={dialog.onBackdrop}
      onClose={dialog.onNativeClose}
    >
      <div className="cc-dialog__surface">
        <header className="cc-dialog__header">
          <div className="cc-dialog__heading">
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId} className="cc-dialog__description">{description}</p>}
          </div>
          {dismissible && (
            <IconButton label="Close dialog" onClick={onClose} size="sm" className="cc-dialog__close">
              <X size={18} />
            </IconButton>
          )}
        </header>
        {children !== undefined && <div className={cx('cc-dialog__body', bodyClassName)}>{children}</div>}
        {footer && <footer className="cc-dialog__footer">{footer}</footer>}
      </div>
    </dialog>,
    document.body,
  );
}
