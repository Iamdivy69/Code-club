import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, RefObject, SyntheticEvent } from 'react';

/** Tracks prefers-reduced-motion so components can swap movement for a cross-fade. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ));
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

/**
 * Keeps a native <dialog> in sync with React state.
 * Native showModal gives us the focus trap, Escape handling and top-layer paint;
 * we only add a short exit phase before calling close().
 */
export function useNativeDialog({
  open,
  onClose,
  closeMs = 160,
  dismissible = true,
  initialFocusRef,
}: {
  open: boolean;
  onClose(): void;
  closeMs?: number;
  dismissible?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduced = useReducedMotion();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      setClosing(false);
      if (!dialog.open) {
        dialog.showModal();
        window.requestAnimationFrame(() => {
          if (initialFocusRef?.current) initialFocusRef.current.focus();
          else dialog.focus();
        });
      }
      return;
    }
    if (!dialog.open) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setClosing(false);
      if (dialog.open) dialog.close();
    }, reduced ? 0 : closeMs);
    return () => window.clearTimeout(timer);
  }, [open, reduced, closeMs, initialFocusRef]);

  useEffect(() => () => {
    const dialog = ref.current;
    if (dialog?.open) dialog.close();
  }, []);

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (dismissible) onClose();
  }

  function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === ref.current && dismissible) onClose();
  }

  function onNativeClose() {
    if (open) onClose();
  }

  return { ref, closing, reduced, dismissible, onCancel, onBackdrop, onNativeClose };
}
