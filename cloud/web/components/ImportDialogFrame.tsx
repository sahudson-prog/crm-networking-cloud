"use client";

import { useEffect, useRef, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui/Button";
import { useBodyScrollLock } from "./useBodyScrollLock";

export function ImportDialogFrame({ title, children, onClose, busy = false, compact = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; compact?: boolean }) {
  useBodyScrollLock(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    // Existing previews render inside this top-layer dialog, without changing their engines.
    // Keep focus on the innermost review/merge surface and restore it on return.
    let activeSurface: HTMLElement = node;
    const returnFocus = new Map<HTMLElement, HTMLElement>();
    const observer = new MutationObserver(() => {
      const surface = Array.from(node.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1) ?? node;
      if (surface === activeSurface) return;
      if (node.contains(activeSurface)) {
        if (document.activeElement instanceof HTMLElement) returnFocus.set(surface, document.activeElement);
        surface.querySelector<HTMLElement>('button:not([disabled])')?.focus();
      } else {
        const previous = returnFocus.get(activeSurface);
        if (previous?.isConnected) previous.focus();
        else surface.querySelector<HTMLElement>('button:not([disabled])')?.focus();
      }
      activeSurface = surface;
    });
    observer.observe(node, { childList: true, subtree: true });
    return () => { observer.disconnect(); node.close(); };
  }, []);

  function dismiss() {
    if (busy) return;
    const nested = Array.from(dialog.current?.querySelectorAll<HTMLElement>('[role="dialog"]') ?? []).at(-1);
    if (nested) nested.querySelector<HTMLButtonElement>(':scope > .modal-head button[aria-label^="Cerrar"]:not([disabled])')?.click();
    else { dialog.current?.close(); onClose(); }
  }

  return createPortal(<dialog ref={dialog} className={`modal-card contact-import-dialog${compact ? " calendar-dialog" : ""}`} aria-labelledby={`${id}-title`} onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); dismiss(); }} onKeyDown={event => {
    if (event.key !== "Tab") return;
    const node = event.currentTarget;
    const surface = Array.from(node.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1) ?? node;
    const items = Array.from(surface.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex="0"]')).filter(item => item.tabIndex >= 0 && item.getClientRects().length > 0);
    const first = items[0], last = items.at(-1);
    if (event.shiftKey && (document.activeElement === first || !surface.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !surface.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
  }}>
    <header className="modal-head">
      <h2 id={`${id}-title`}>{title}</h2>
      <Button disabled={busy} aria-label="Cerrar importación" icon="close" square onClick={dismiss} />
    </header>
    {children}
  </dialog>, document.body);
}
