"use client";

import { useMemo } from "react";

import {
  icsReviewDescription,
  type IcsImportReviewSnapshot
} from "../lib/icsImportReview";
import type { SyncPreviewChange } from "../lib/syncOrchestrator";
import { SyncPreviewDialog, type SyncPreviewTabDefinition } from "./SyncPreviewDialog";

const ICS_PREVIEW_TABS: readonly SyncPreviewTabDefinition[] = [
  { key: "new", label: "Nuevas", matches: category("new") },
  { key: "modified", label: "Modificadas", matches: category("modified") },
  {
    key: "possible_duplicate",
    label: "Posibles coincidencias",
    description: "Coinciden en fecha, título y participantes con otra cita. No se seleccionan automáticamente.",
    matches: category("possible_duplicate")
  },
  { key: "unchanged", label: "Ya registradas sin cambios", matches: category("unchanged") }
];

export function IcsImportPreviewDialog({
  applying,
  feedbackMessage,
  onClose,
  onConfirmSelection,
  open,
  snapshot
}: {
  applying?: boolean;
  feedbackMessage?: string;
  onClose: () => void;
  onConfirmSelection: (changeIds: string[]) => void;
  open: boolean;
  snapshot: IcsImportReviewSnapshot | null;
}) {
  const tabs = useMemo(
    () => ICS_PREVIEW_TABS.filter((tab) => snapshot?.changes.some(tab.matches)),
    [snapshot]
  );
  if (!snapshot) return null;

  const found = snapshot.sourceCounts.total;
  const contacts = new Set(snapshot.events.flatMap(row => row.focusContactIds)).size;
  const registered = snapshot.changes.filter(row => row.metadata?.existingInteractionId).length;
  const summary = [
    found === 1 ? "Encontramos 1 cita." : `Encontramos ${found} citas.`,
    "Revisa las coincidencias con tus contactos.",
    `Contactos en Foco identificados: ${contacts}.`,
    `Citas sin contacto en Foco identificado: ${snapshot.focusOmittedCount}.`,
    `Citas ya registradas con vínculo ICS: ${registered}.`
  ].join(" ");
  return (
    <SyncPreviewDialog
      applyLabel="Importar selección"
      applying={applying}
      applyingLabel="Importando…"
      progress={applying ? { label: "Importando citas…", indeterminate: true } : undefined}
      changes={snapshot.changes}
      description={`${summary} ${icsReviewDescription(snapshot)}`}
      feedbackMessage={feedbackMessage}
      feedbackTone="error"
      onApply={(selectedChanges) => onConfirmSelection(selectedChanges.map((change) => change.id))}
      onClose={onClose}
      open={open}
      sortChanges={newestIcsChangeFirst}
      tabs={tabs}
      title="Revisar citas de iCalendar"
    />
  );
}

function category(value: string) {
  return (change: SyncPreviewChange) => change.metadata?.icsCategory === value;
}

function newestIcsChangeFirst(left: SyncPreviewChange, right: SyncPreviewChange) {
  const leftTime = metadataTime(left.metadata?.icsStartInstant);
  const rightTime = metadataTime(right.metadata?.icsStartInstant);
  if (leftTime === rightTime) return 0;
  return rightTime - leftTime;
}

function metadataTime(value: unknown) {
  if (typeof value !== "string") return Number.NEGATIVE_INFINITY;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}
