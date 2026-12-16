"use client";

import { useEffect, useRef, useState } from "react";
import { lifecycleAvailable, lifecycleEnabled } from "../lib/calendarSourceLifecycle";
import { CalendarSyncSection } from "./CalendarSyncSection";
import { Button } from "./ui/Button";

export function ActivitySyncButton() {
  const [sourceAccess, setSourceAccess] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const controlRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!lifecycleEnabled) return;
    let active = true;
    void lifecycleAvailable().then(allowed => {
      if (active) setSourceAccess(allowed);
    }).catch(() => {
      if (active) setSourceAccess(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!controlRef.current?.contains(event.target as Node)) setPopoverOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPopoverOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [popoverOpen]);

  if (!sourceAccess) return null;
  return (
    <span className="activity-sync-control global-activity-sync-control" ref={controlRef}>
      <Button
        aria-expanded={popoverOpen}
        aria-haspopup="dialog"
        aria-label="Sincronización"
        className="global-activity-sync state-normal"
        icon="sync"
        onClick={() => setPopoverOpen(true)}
        onFocus={() => setPopoverOpen(true)}
        square
        tone="secondary"
      />
      {popoverOpen && (
        <section aria-label="Estado de sincronización" className="activity-sync-popover" role="dialog">
          <div className="activity-sync-popover-heading"><strong>Sincronización</strong></div>
          <div className="activity-sync-service-list">
            <CalendarSyncSection onOpen={() => setPopoverOpen(false)} />
          </div>
        </section>
      )}
    </span>
  );
}
