import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent as ReactPointerEvent, RefObject, SyntheticEvent } from 'react';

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
  const mounted = useRef<HTMLDialogElement | null>(null);
  const backdropPressed = useRef(false);
  const reduced = useReducedMotion();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    mounted.current = ref.current;
  });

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
    // Refs are detached before passive-effect cleanup, so use the node captured while mounted.
    const dialog = mounted.current;
    if (dialog?.open) dialog.close();
  }, []);

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (dismissible) onClose();
  }

  function onBackdropDown(event: ReactPointerEvent<HTMLDialogElement>) {
    backdropPressed.current = event.target === ref.current;
  }

  function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
    // A drag that starts inside the dialog and ends over the backdrop must not dismiss it.
    const pressedOnBackdrop = backdropPressed.current;
    backdropPressed.current = false;
    if (pressedOnBackdrop && event.target === ref.current && dismissible) onClose();
  }

  function onNativeClose() {
    // The close event is queued: if the dialog was reopened before it fired (StrictMode remounts a
    // dialog that mounts already open), it is stale and must not dismiss the dialog.
    if (open && !ref.current?.open) onClose();
  }

  return { ref, closing, reduced, dismissible, onCancel, onBackdrop, onBackdropDown, onNativeClose };
}
