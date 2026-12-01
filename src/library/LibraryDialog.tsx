import { useLayoutEffect, useRef, type ReactNode } from "react";

type Props = {
  open?: boolean;
  className: string;
  labelledBy: string;
  onDismiss: () => void;
  dismissible?: boolean;
  alert?: boolean;
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
};

export default function LibraryDialog({ open = true, className, labelledBy, onDismiss, dismissible = true, alert = false, returnFocus, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const focusFallback = useRef(returnFocus);

  useLayoutEffect(() => { focusFallback.current = returnFocus; }, [returnFocus]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const previous = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) {
        previous.focus({ preventScroll: true });
      } else {
        focusFallback.current?.()?.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return <dialog ref={dialog} className={`library-dialog ${className}${open ? " is-open" : ""}`} aria-labelledby={labelledBy} role={alert ? "alertdialog" : undefined}
    onCancel={event => { event.preventDefault(); if (dismissible) onDismiss(); }}
    onKeyDown={event => {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || event.key !== "Tab" || target.closest("dialog") !== event.currentTarget) return;
      const tabbable = [...event.currentTarget.querySelectorAll<HTMLElement>("button, input, select, textarea, summary, a[href], [tabindex]")]
        .filter(element => element.tabIndex >= 0 && !element.matches(":disabled") && !element.closest("[inert]") && element.checkVisibility({ visibilityProperty: true }));
      event.preventDefault();
      if (!tabbable.length) return;
      const current = tabbable.indexOf(target);
      const start = current < 0 && event.shiftKey ? 0 : current;
      const next = (start + (event.shiftKey ? -1 : 1) + tabbable.length) % tabbable.length;
      tabbable[next].focus();
    }}
    onClick={event => { if (event.target === event.currentTarget && dismissible) onDismiss(); }}>
    {children}
  </dialog>;
}
