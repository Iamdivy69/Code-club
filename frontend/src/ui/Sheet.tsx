import { useId } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { useNativeDialog } from './hooks';
import { cx } from './utils';

export interface SheetProps {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  side?: 'left' | 'right' | 'bottom';
  dismissible?: boolean;
  className?: string;
  bodyClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  'data-testid'?: string;
}

/**
 * Edge sheet built on <dialog>, so focus trapping and Escape are native.
 * Right/left on desktop; a bottom sheet can be requested for mobile flows.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  side = 'right',
  dismissible = true,
  className,
  bodyClassName,
  initialFocusRef,
  'data-testid': testId,
}: SheetProps) {
  const base = useId().replace(/[^a-zA-Z0-9_-]+/g, '');
  const titleId = `cc-sheet-title-${base}`;
  const descriptionId = description ? `cc-sheet-description-${base}` : undefined;
  const dialog = useNativeDialog({ open, onClose, dismissible, initialFocusRef, closeMs: 220 });

  if (typeof document === 'undefined') return null;
  return createPortal(
    <dialog
      ref={dialog.ref}
      className={cx('cc-sheet', className)}
      data-side={side}
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-closing={dialog.closing || undefined}
      data-testid={testId}
      onCancel={dialog.onCancel}
      onClick={dialog.onBackdrop}
      onClose={dialog.onNativeClose}
    >
      <div className="cc-sheet__surface">
        <header className="cc-sheet__header">
          <div className="cc-sheet__heading">
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId} className="cc-sheet__description">{description}</p>}
          </div>
          {dismissible && (
            <IconButton label="Close panel" onClick={onClose} size="sm" className="cc-sheet__close">
              <X size={18} />
            </IconButton>
          )}
        </header>
        {children !== undefined && <div className={cx('cc-sheet__body', bodyClassName)}>{children}</div>}
        {footer && <footer className="cc-sheet__footer">{footer}</footer>}
      </div>
    </dialog>,
    document.body,
  );
}
