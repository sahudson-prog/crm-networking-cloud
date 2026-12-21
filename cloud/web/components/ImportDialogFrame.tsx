"use client";

import { useEffect, useRef, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui/Button";
import { useBodyScrollLock } from "./useBodyScrollLock";

export function ImportDialogFrame({ title, children, onClose, busy = false, compact = false, closeLabel = "Cerrar importación" }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; compact?: boolean; closeLabel?: string }) {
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
    const returnFocus = new WeakMap<HTMLElement, HTMLElement>();
    // Reading can disable or remount the trigger before the preview opens.
    let trigger: string | undefined;
    function rememberTrigger(event: MouseEvent) {
      if (activeSurface !== node || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (button) trigger = button.dataset.importTrigger;
    }
    node.addEventListener("click", rememberTrigger, true);
    const observer = new MutationObserver(() => {
      const surface = Array.from(node.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1) ?? node;
      if (surface === activeSurface) return;
      if (node.contains(activeSurface)) {
        const opener = trigger && activeSurface === node
          ? Array.from(node.querySelectorAll<HTMLButtonElement>("button[data-import-trigger]")).find(button => button.dataset.importTrigger === trigger)
          : null;
        trigger = undefined;
        const previous = opener ?? document.activeElement;
        if (previous instanceof HTMLElement && activeSurface.contains(previous)) returnFocus.set(surface, previous);
        surface.querySelector<HTMLElement>('button:not([disabled])')?.focus();
      } else {
        const previous = returnFocus.get(activeSurface);
        if (previous?.isConnected) previous.focus();
        else surface.querySelector<HTMLElement>('button:not([disabled])')?.focus();
      }
      activeSurface = surface;
    });
    observer.observe(node, { childList: true, subtree: true });
    return () => {
      node.removeEventListener("click", rememberTrigger, true);
      observer.disconnect();
      node.close();
    };
  }, []);

  function dismiss() {
    if (busy) return;
    const nested = Array.from(dialog.current?.querySelectorAll<HTMLElement>('[role="dialog"]') ?? []).at(-1);
    if (nested) {
      const selector = nested.matches(".sync-preview-dialog")
        ? "button[data-sync-preview-close]:enabled"
        : ':scope > .modal-head button[aria-label^="Cerrar"]:not([disabled])';
      nested.querySelector<HTMLButtonElement>(selector)?.click();
      return;
    }
    dialog.current?.close();
    onClose();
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
      <Button disabled={busy} aria-label={closeLabel} icon="close" square onClick={dismiss} />
    </header>
    {children}
  </dialog>, document.body);
}
