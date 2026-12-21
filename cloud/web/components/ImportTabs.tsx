"use client";

import type { ReactNode } from "react";

export function ImportTabs<T extends string>({ id, label, items, labels, value, onChange, disabled, commonPanel, className }: {
  id: string; label: string; items: readonly T[]; labels?: Record<T, ReactNode>; value: T | null;
  onChange: (item: T) => void; disabled?: boolean; commonPanel?: boolean; className?: string;
}) {
  return <div role="tablist" aria-label={label} className={className ? "vcard-help-tabs " + className : "vcard-help-tabs"}>
    {items.map((item, index) => <button type="button" role="tab" key={item} id={`${id}-${item}`}
      disabled={disabled} aria-controls={commonPanel ? `${id}-panel` : `${id}-${item}-panel`}
      aria-selected={item === value} tabIndex={item === value ? 0 : -1}
      className={`button ${item === value ? "primary" : "secondary"}`}
      onClick={() => onChange(item)} onKeyDown={event => {
        const n = items.length;
        const next = event.key === "Home" ? 0 : event.key === "End" ? n - 1
          : event.key === "ArrowRight" ? (index + 1) % n : event.key === "ArrowLeft" ? (index + n - 1) % n : null;
        if (next !== null) {
          event.preventDefault(); onChange(items[next]); document.getElementById(`${id}-${items[next]}`)?.focus();
        }
      }}>{labels?.[item] ?? item}</button>)}
  </div>;
}
