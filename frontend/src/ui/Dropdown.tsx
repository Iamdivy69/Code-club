import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { cx, domId } from './utils';

export interface MenuItem {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  to?: string;
  href?: string;
  onSelect?(): void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface DropdownMenuProps {
  trigger: ReactNode;
  label: string;
  header?: ReactNode;
  items: MenuItem[];
  align?: 'start' | 'end';
  triggerClassName?: string;
  menuClassName?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Trigger-anchored menu with roving focus, Escape to close, click-outside
 * dismissal, and a transform-origin at the trigger. Portaled so scrolling
 * containers cannot clip it.
 */
export function DropdownMenu({
  trigger,
  label,
  header,
  items,
  align = 'end',
  triggerClassName,
  menuClassName,
  className,
  'data-testid': testId,
}: DropdownMenuProps) {
  const base = domId(useId());
  const menuId = `cc-menu-${base}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [style, setStyle] = useState<CSSProperties>({});

  const enabledIndexes = items.map((item, index) => ({ item, index })).filter(({ item }) => !item.disabled).map(({ index }) => index);

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  useLayoutEffect(() => {
    if (!open) return;
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    function position() {
      if (!triggerEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const estimatedHeight = Math.min(380, 16 + items.length * 48);
      const menuWidth = menuRef.current?.getBoundingClientRect().width ?? 256;
      const openUp = rect.bottom + estimatedHeight + 12 > window.innerHeight && rect.top > estimatedHeight;
      const next: CSSProperties = {
        top: openUp ? undefined : rect.bottom + 6,
        bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
        maxHeight: Math.max(120, openUp ? rect.top - 12 : window.innerHeight - rect.bottom - 18),
      };
      if (align === 'end') {
        next.right = Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - menuWidth - 8));
      } else {
        next.left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
      }
      setStyle(next);
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, items.length, align]);

  useEffect(() => {
    if (!open) return;
    const first = enabledIndexes[0] ?? 0;
    setActive(first);
    const frame = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>(`[data-index="${first}"]`)?.focus();
    });
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // enabledIndexes is derived from items; the effect should only rerun on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function move(delta: number) {
    if (!enabledIndexes.length) return;
    const current = enabledIndexes.indexOf(active);
    const next = current === -1
      ? enabledIndexes[0]
      : enabledIndexes[(current + delta + enabledIndexes.length) % enabledIndexes.length];
    setActive(next);
    menuRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  }

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (enabledIndexes.length) {
        setActive(enabledIndexes[0]);
        menuRef.current?.querySelector<HTMLElement>(`[data-index="${enabledIndexes[0]}"]`)?.focus();
      }
    } else if (event.key === 'End') {
      event.preventDefault();
      if (enabledIndexes.length) {
        const last = enabledIndexes[enabledIndexes.length - 1];
        setActive(last);
        menuRef.current?.querySelector<HTMLElement>(`[data-index="${last}"]`)?.focus();
      }
    } else if (event.key === 'Tab') {
      close();
    }
  }

  function choose(item: MenuItem, focusAfter: boolean) {
    if (item.disabled) return;
    close(focusAfter);
    item.onSelect?.();
  }

  const content = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={label}
      data-open-up={style.bottom !== undefined || undefined}
      className={cx('cc-menu', menuClassName)}
      style={style}
      onKeyDown={onMenuKeyDown}
    >
      {header && <div className="cc-menu__header" role="presentation">{header}</div>}
      {items.map((item, index) => {
        const itemClass = cx(
          'cc-menu__item',
          item.danger && 'cc-menu__item--danger',
          item.disabled && 'cc-menu__item--disabled',
        );
        const body = (
          <>
            {item.icon && <span className="cc-menu__icon" aria-hidden="true">{item.icon}</span>}
            <span className="cc-menu__text">
              <span className="cc-menu__label">{item.label}</span>
              {item.description && <span className="cc-menu__description">{item.description}</span>}
            </span>
          </>
        );
        return (
          <div key={item.id} role="none">
            {item.separatorBefore && <div className="cc-menu__separator" role="separator" />}
            {item.to ? (
              <Link
                to={item.to}
                role="menuitem"
                tabIndex={-1}
                data-index={index}
                data-active={index === active || undefined}
                className={itemClass}
                aria-disabled={item.disabled || undefined}
                onClick={(event) => {
                  if (item.disabled) {
                    event.preventDefault();
                    return;
                  }
                  item.onSelect?.();
                  close(false);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {body}
              </Link>
            ) : item.href ? (
              <a
                href={item.href}
                role="menuitem"
                tabIndex={-1}
                data-index={index}
                data-active={index === active || undefined}
                className={itemClass}
                aria-disabled={item.disabled || undefined}
                onClick={(event) => {
                  if (item.disabled) {
                    event.preventDefault();
                    return;
                  }
                  item.onSelect?.();
                  close(false);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {body}
              </a>
            ) : (
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-index={index}
                data-active={index === active || undefined}
                className={itemClass}
                disabled={item.disabled}
                onClick={() => choose(item, true)}
                onMouseEnter={() => setActive(index)}
              >
                {body}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <span className={cx('cc-menu-anchor', className)} data-testid={testId}>
      <button
        ref={triggerRef}
        type="button"
        className={cx('cc-menu-trigger', triggerClassName)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="cc-menu-layer" data-align={align}>{content}</div>,
        document.body,
      )}
    </span>
  );
}
