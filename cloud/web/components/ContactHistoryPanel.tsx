"use client";

import type { InteractionRow, InteractionParticipantRow, ExternalInteractionSourceRow } from "../lib/readModel";
import { groupParticipantsByInteraction, groupSourcesByInteraction, InteractionTimelineList } from "./InteractionTimelineList";
import { Button } from "./ui/Button";
import { useMemo, type ReactNode } from "react";

export function ContactHistoryPanel({ interactions, participants, sources, expanded, setExpanded, onEdit, onRegister, titleSuffix, coffeeDateInteractionId }: {
  interactions: InteractionRow[];
  participants: InteractionParticipantRow[];
  sources: ExternalInteractionSourceRow[];
  expanded: Set<string>;
  setExpanded: (update: Set<string> | ((previous: Set<string>) => Set<string>)) => void;
  onEdit: (interaction: InteractionRow) => void;
  onRegister?: () => void;
  titleSuffix?: ReactNode; coffeeDateInteractionId?: string;
}) {
  const participantsByInteraction = useMemo(() => groupParticipantsByInteraction(participants), [participants]);
  const sourcesByInteraction = useMemo(() => groupSourcesByInteraction(sources), [sources]);
  return <section className="panel contact-interactions-panel contact-history-panel">
    <div className={onRegister ? "panel-header contact-history-header-actions" : "panel-header"}>
      <div className="contact-history-heading">
        <h2 className="panel-title">Historia{titleSuffix}</h2>
        {onRegister ? <Button className="contact-history-register" tone="primary" icon="plus" onClick={onRegister}>Registrar interacción</Button> : null}
      </div>
      <div className="toolbar">
        <Button aria-label="Expandir todas" icon="expand" onClick={() => setExpanded(new Set(interactions.map(item => item.id)))} square />
        <Button aria-label="Contraer todas" icon="collapse" onClick={() => setExpanded(new Set())} square />
      </div>
    </div>
    <InteractionTimelineList expandedIds={expanded} interactions={interactions} participantsByInteraction={participantsByInteraction}
      sourcesByInteraction={sourcesByInteraction} onEdit={onEdit} coffeeDateInteractionId={coffeeDateInteractionId}
      onOpenChange={(id, open) => setExpanded(previous => { const next = new Set(previous); if (open) next.add(id); else next.delete(id); return next; })} />
  </section>;
}
