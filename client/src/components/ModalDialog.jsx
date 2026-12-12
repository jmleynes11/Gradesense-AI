import { useEffect, useRef } from "react";

export default function ModalDialog({ open = true, onDismiss, returnFocusRef, fallbackFocusRef, dismissOnBackdrop = false, className = "", children, ...props }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const opener = returnFocusRef?.current || document.activeElement;
    dialog.showModal();
    dialog.querySelector("[data-dialog-initial-focus]")?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      const returnTarget = opener?.isConnected && opener.getClientRects().length ? opener : fallbackFocusRef?.current;
      returnTarget?.focus({ preventScroll: true });
    };
  }, [open, returnFocusRef, fallbackFocusRef]);

  function keepTabInside(event) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const dialog = event.currentTarget;
    const controls = [...dialog.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex]")]
      .filter((control) => control.tabIndex >= 0 && !control.matches(":disabled") && control.getClientRects().length && getComputedStyle(control).visibility === "visible");
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || !controls.includes(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return <dialog {...props} className={`workspace-dialog ${className}`} ref={dialogRef}
    onCancel={(event) => { event.preventDefault(); onDismiss?.(); }}
    onKeyDown={keepTabInside}
    onClick={dismissOnBackdrop ? (event) => { if (event.target === event.currentTarget) onDismiss?.(); } : undefined}>
    {children}
  </dialog>;
}
