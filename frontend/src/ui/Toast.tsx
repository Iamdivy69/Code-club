import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { cx } from './utils';

export type ToastTone = 'default' | 'success' | 'error' | 'info' | 'warning' | 'loading';

export interface ToastAction {
  label: string;
  onClick(event: MouseEvent<HTMLButtonElement>): void;
}

export interface ToastOptions {
  id?: string;
  description?: ReactNode;
  duration?: number;
  action?: ToastAction;
  dismissible?: boolean;
}

interface ToastRecord {
  id: string;
  tone: ToastTone;
  message: ReactNode;
  description?: ReactNode;
  action?: ToastAction;
  duration: number;
  dismissible: boolean;
  leaving: boolean;
}

type AddToast = (message: ReactNode, options?: ToastOptions) => string;

export type ToastApi = AddToast & {
  success: AddToast;
  error: AddToast;
  info: AddToast;
  warning: AddToast;
  loading: AddToast;
  dismiss(id?: string): void;
};

const Context = createContext<ToastApi | null>(null);
const CLOSE_MS = 220;

const icons: Record<ToastTone, ReactNode> = {
  default: <Info size={17} aria-hidden="true" />,
  success: <CheckCircle2 size={17} aria-hidden="true" />,
  error: <XCircle size={17} aria-hidden="true" />,
  info: <Info size={17} aria-hidden="true" />,
  warning: <AlertTriangle size={17} aria-hidden="true" />,
  loading: <Loader2 className="cc-spin" size={17} aria-hidden="true" />,
};

/**
 * Small toast system: one provider, a `toast()` function usable anywhere, and
 * transitions (not keyframes) so rapid toasts retarget instead of restarting.
 * Timers pause while the pointer or keyboard focus is inside a toast.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const autoTimers = useRef(new Map<string, number>());
  const closeTimers = useRef(new Map<string, number>());
  const closing = useRef(new Set<string>());
  const toastsRef = useRef<ToastRecord[]>([]);
  const counter = useRef(0);

  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  useEffect(() => () => {
    autoTimers.current.forEach((timer) => window.clearTimeout(timer));
    autoTimers.current.clear();
    closeTimers.current.forEach((timer) => window.clearTimeout(timer));
    closeTimers.current.clear();
  }, []);

  const clearAuto = useCallback((id: string) => {
    const timer = autoTimers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      autoTimers.current.delete(id);
    }
  }, []);

  const startClose = useCallback((id: string) => {
    if (closing.current.has(id)) return;
    closing.current.add(id);
    clearAuto(id);
    setToasts((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    const timer = window.setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
      closing.current.delete(id);
      closeTimers.current.delete(id);
    }, CLOSE_MS);
    closeTimers.current.set(id, timer);
  }, [clearAuto]);

  const schedule = useCallback((id: string, duration: number) => {
    clearAuto(id);
    if (!Number.isFinite(duration) || duration <= 0) return;
    const timer = window.setTimeout(() => startClose(id), duration);
    autoTimers.current.set(id, timer);
  }, [clearAuto, startClose]);

  const add = useCallback((tone: ToastTone, message: ReactNode, options: ToastOptions = {}) => {
    const id = options.id ?? `cc-toast-${++counter.current}`;
    const duration = options.duration ?? (tone === 'error' ? 6000 : tone === 'loading' ? Infinity : 4200);
    const record: ToastRecord = {
      id,
      tone,
      message,
      description: options.description,
      action: options.action,
      duration,
      dismissible: options.dismissible ?? true,
      leaving: false,
    };
    const pendingClose = closeTimers.current.get(id);
    if (pendingClose !== undefined) {
      window.clearTimeout(pendingClose);
      closeTimers.current.delete(id);
    }
    closing.current.delete(id);
    const current = toastsRef.current;
    if (current.length >= 4 && !current.some((item) => item.id === id)) {
      // The list keeps the newest four; clear the evicted toast's timers so they cannot fire later.
      const evicted = current[0]!;
      clearAuto(evicted.id);
      const evictedClose = closeTimers.current.get(evicted.id);
      if (evictedClose !== undefined) {
        window.clearTimeout(evictedClose);
        closeTimers.current.delete(evicted.id);
      }
      closing.current.delete(evicted.id);
    }
    setToasts((list) => {
      const exists = list.some((item) => item.id === id);
      if (exists) return list.map((item) => (item.id === id ? record : item));
      return [...list.slice(-3), record];
    });
    schedule(id, duration);
    return id;
  }, [schedule]);

  const dismiss = useCallback((id?: string) => {
    if (id) {
      startClose(id);
      return;
    }
    toastsRef.current.forEach((item) => startClose(item.id));
  }, [startClose]);

  const api = useMemo(() => {
    const toast = ((message: ReactNode, options?: ToastOptions) => add('default', message, options)) as ToastApi;
    toast.success = (message, options) => add('success', message, options);
    toast.error = (message, options) => add('error', message, options);
    toast.info = (message, options) => add('info', message, options);
    toast.warning = (message, options) => add('warning', message, options);
    toast.loading = (message, options) => add('loading', message, options);
    toast.dismiss = dismiss;
    return toast;
  }, [add, dismiss]);

  function pause(id: string) {
    clearAuto(id);
  }

  function resume(id: string) {
    const record = toastsRef.current.find((item) => item.id === id);
    if (record && record.tone !== 'loading' && !record.leaving) schedule(id, record.duration);
  }

  return (
    <Context.Provider value={api}>
      {children}
      {typeof document !== 'undefined' && createPortal(
        <div className="cc-toaster" aria-live="polite" aria-relevant="additions text" data-testid="toaster">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={cx('cc-toast', `cc-toast--${toast.tone}`, toast.leaving && 'cc-toast--leaving')}
              role={toast.tone === 'error' ? 'alert' : 'status'}
              data-testid={`toast-${toast.id}`}
              onMouseEnter={() => pause(toast.id)}
              onMouseLeave={() => resume(toast.id)}
              onFocusCapture={() => pause(toast.id)}
              onBlurCapture={() => resume(toast.id)}
            >
              <span className="cc-toast__icon" aria-hidden="true">{icons[toast.tone]}</span>
              <div className="cc-toast__content">
                <p className="cc-toast__title">{toast.message}</p>
                {toast.description && <p className="cc-toast__description">{toast.description}</p>}
                {toast.action && (
                  <button
                    type="button"
                    className="cc-toast__action"
                    onClick={(event) => {
                      toast.action?.onClick(event);
                      if (!event.defaultPrevented) startClose(toast.id);
                    }}
                  >
                    {toast.action.label}
                  </button>
                )}
              </div>
              {toast.dismissible && (
                <button
                  type="button"
                  className="cc-toast__close"
                  aria-label="Dismiss notification"
                  onClick={() => startClose(toast.id)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </Context.Provider>
  );
}

export function useToast(): ToastApi {
  const value = useContext(Context);
  if (!value) throw new Error('useToast must be used inside <ToastProvider>.');
  return value;
}
