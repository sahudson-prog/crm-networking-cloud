"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  deleteObjective,
  objectiveTypeLabel,
  readContactIdsForObjective,
  readObjectives,
  saveObjective,
  setObjectiveContactAssignments,
  type ObjectiveEditorInput
} from "../lib/cycleObjectiveActions";
import { readAllActiveContacts } from "../lib/cloudData";
import { formatContactCompanyRole, joinCompact } from "../lib/format";
import type { ContactRow, ObjectiveRow, ObjectiveType } from "../lib/readModel";
import { Button } from "./ui/Button";
import { EmptyValue } from "./ui/EmptyValue";
import { ViewSkeleton } from "./ui/ViewSkeleton";
import { OperationStatus } from "./ui/OperationStatus";
import { Icon } from "./ui/Icon";
import { NetworkingCyclePanel, type EditCycle } from "./NetworkingCyclePanel";
import { OpportunityBoard } from "./OpportunityBoard";
import { OpportunityEditor, type OpportunityEditorRequest } from "./OpportunityEditor";
import { peekSharedView } from "../lib/indicatorReads";
import { peekViewCycle } from "../lib/viewCycleRead";
import { priorityError, priorityText } from "../lib/priorityMessages";

const OBJECTIVE_PAGE_TYPES: ObjectiveType[] = ["INDUSTRY", "COMPANY", "ROLE"];

const emptyDraft: ObjectiveEditorInput = {
  objectiveName: "",
  objectiveType: "COMPANY",
  priorityLevel: "MEDIUM",
  objectiveDescription: "",
  isActive: true
};

export function ObjectivesPage({ onEditCycle, onboardingCoach, onCycleReadyChange, showOpportunities = true }: {
  onEditCycle?: EditCycle;
  onboardingCoach?: ReactNode;
  onCycleReadyChange?: (ready: boolean) => void;
  showOpportunities?: boolean;
} = {}) {
  const [cached] = useState(() => peekSharedView<ObjectiveRow[]>("objectives:false"));
  const [cachedCycle] = useState(peekViewCycle);
  const [objectives, setObjectives] = useState<ObjectiveRow[]>(cached ?? []);
  const [draft, setDraft] = useState<ObjectiveEditorInput>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const editorDialog = useRef<HTMLDialogElement>(null);
  const archiveDialog = useRef<HTMLDialogElement>(null);
  const archivePending = useRef(false);
  const [archiving, setArchiving] = useState<ObjectiveRow | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [loading, setLoading] = useState(true);
  const [cycleLoading, setCycleLoading] = useState(!cachedCycle);
  const [initialComplete, setInitialComplete] = useState(false);
  const [priorityReadError, setPriorityReadError] = useState("");
  const [prioritiesLoaded, setPrioritiesLoaded] = useState(Boolean(cached));
  const priorityLoadVersion = useRef(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [linkingObjective, setLinkingObjective] = useState<ObjectiveRow | null>(null);
  const [cycleReady, setCycleReady] = useState(Boolean(!cachedCycle?.stale && cachedCycle?.cycles.some(cycle => cycle.status === "active" && cycle.started_at)));
  const [opportunityRevision, setOpportunityRevision] = useState(0);
  const [opportunityEditor, setOpportunityEditor] = useState<OpportunityEditorRequest | null>(null);

  const grouped = useMemo(() => groupObjectives(objectives), [objectives]);

  useEffect(() => {
    void loadObjectives();
    return () => { priorityLoadVersion.current += 1; };
  }, []);
  useEffect(() => {
    if (!cycleLoading && !loading) setInitialComplete(true);
  }, [cycleLoading, loading]);
  useEffect(() => { onCycleReadyChange?.(initialComplete && cycleReady && !priorityReadError); },
    [initialComplete, cycleReady, priorityReadError, onCycleReadyChange]);
  useEffect(() => { if (editorOpen && !editorDialog.current?.open) editorDialog.current?.showModal(); }, [editorOpen]);
  useEffect(() => { if (archiving && !archiveDialog.current?.open) archiveDialog.current?.showModal(); }, [archiving]);
  const success = message === priorityText.saved || message === priorityText.archived || message === priorityText.linked;
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [message, success]);

  async function loadObjectives() {
    const version = ++priorityLoadVersion.current;
    setLoading(true);
    try {
      const rows = await readObjectives();
      if (version !== priorityLoadVersion.current) return false;
      setObjectives(rows); setPrioritiesLoaded(true); setPriorityReadError("");
      return true;
    } catch (error) {
      if (version === priorityLoadVersion.current) setPriorityReadError(priorityError("load", error));
      return false;
    } finally {
      if (version === priorityLoadVersion.current) setLoading(false);
    }
  }

  function editObjective(objective: ObjectiveRow) {
    setEditingId(objective.id);
    setDraft({
      objectiveId: objective.id,
      objectiveName: objective.objective_name,
      objectiveType: objective.objective_type,
      priorityLevel: objective.priority_level,
      objectiveDescription: objective.objective_description,
      isActive: objective.is_active
    });
    setMessage("");
    setEditorOpen(true);
  }

  function addObjective(type: ObjectiveType) {
    setEditingId("");
    setDraft({ ...emptyDraft, objectiveType: type });
    setMessage("");
    setEditorOpen(true);
  }

  function resetDraft() {
    setEditorOpen(false);
    setEditingId("");
    setDraft(emptyDraft);
  }

  async function submitDraft() {
    if (!draft.objectiveName.trim()) return;
    setSaving(true);
    setMessage("");
    try {
      await saveObjective({ ...draft, objectiveId: editingId || undefined });
      editorDialog.current?.close();
      if (await loadObjectives()) setMessage(priorityText.saved);
    } catch (error) {
      setMessage(priorityError("save", error));
    } finally {
      setSaving(false);
    }
  }

  function openArchive(objective: ObjectiveRow) {
    setMessage("");
    setArchiveError("");
    setArchiving(objective);
  }

  async function confirmArchive() {
    if (!archiving || archivePending.current) return;
    archivePending.current = true;
    setSaving(true);
    setArchiveError("");
    try {
      await deleteObjective(archiving.id);
      archiveDialog.current?.close();
      if (await loadObjectives()) setMessage(priorityText.archived);
    } catch (error) {
      setArchiveError(priorityError("archive", error));
    } finally {
      archivePending.current = false;
      setSaving(false);
    }
  }

  return (
    <>
    <div className={`objectives-page ${onboardingCoach ? "onboarding-objectives-page" : ""} ${showOpportunities ? "" : "structural-view"}`}>
      {onboardingCoach ? <div className="objectives-onboarding-coach">{onboardingCoach}</div> : null}
      <NetworkingCyclePanel mode={showOpportunities ? "standard" : "objectives"} onEditCycle={onEditCycle} onReadyChange={setCycleReady} onLoadingChange={setCycleLoading}
        title={showOpportunities ? "Mi objetivo" : "Mis objetivos"} className={showOpportunities ? "" : "panel functional-block"}
        onCycleChange={() => { void loadObjectives(); setOpportunityRevision((value) => value + 1); }} />
      {cycleLoading && !cycleReady ? <section className="panel functional-block">
        <h2 className="panel-title"><Icon name="tag" /> Prioridades<OperationStatus label="Prioridades" showConfirmation={false} resolved={false} busy={loading || cycleLoading} error={priorityReadError} onRetry={() => void loadObjectives()} /></h2>
        <ViewSkeleton kind="board" columns={4} label="Prioridades" />
      </section> : null}
      {!cycleLoading && !cycleReady && !showOpportunities ? <section className="panel functional-block" aria-labelledby="priorities-unavailable-title">
        <h2 className="panel-title" id="priorities-unavailable-title"><Icon name="tag" />Prioridades<OperationStatus label="Prioridades" showConfirmation={false} resolved={prioritiesLoaded} busy={loading} error={priorityReadError} onRetry={() => void loadObjectives()} /></h2>
        <p className="priority-chip-intro">Estas prioridades guiarán tu proceso actual. Podrás etiquetar contactos y oportunidades y darles seguimiento.</p>
        <p className="empty-value">Las prioridades requieren un proceso activo con inicio confirmado.</p>
      </section> : null}
      {cycleReady ? <>
      <section className={`objectives-priorities ${showOpportunities ? "" : "panel structural-priorities functional-block"}`} aria-labelledby="priorities-title">
        <div className="panel-header">
          <h2 className="panel-title" id="priorities-title"><Icon name="tag" /> Prioridades<OperationStatus label="Prioridades" showConfirmation={false} resolved={prioritiesLoaded} busy={loading || saving} confirming={saving} error={priorityReadError} onRetry={() => void loadObjectives()} /></h2>
        </div>
        <p className="priority-chip-intro">Estas prioridades guiarán tu proceso actual. Podrás etiquetar contactos y oportunidades y darles seguimiento.</p>
        <div className="contacts-status-toolbar objectives-status-toolbar">
          <p className={`contacts-status-feedback priority-feedback ${priorityReadError || (message && !success) ? "form-error" : "form-success"}`} role="status" aria-live="polite">
            {priorityReadError || (!editorOpen ? message : "")}
          </p>
          {priorityReadError ? <Button icon="sync" square disabled={loading} aria-label="Reintentar lectura de Prioridades" onClick={() => void loadObjectives()} /> : null}
        </div>

      {prioritiesLoaded ? (
        <section className="priority-chip-groups" aria-busy={loading}>
          {OBJECTIVE_PAGE_TYPES.map((type) => {
            const rows = grouped.get(type) ?? [];
            const active = rows.filter((objective) => objective.is_active);
            const label = objectiveTypeLabel(type);
            const disabled = loading || saving || Boolean(priorityReadError);
            return (
              <div className="onboarding-priority-group" key={type}>
                <h3>{label}</h3>
                <div>
                  <div className="onboarding-priority-options">
                    {active.map((objective) => (
                      <PriorityActionChip key={objective.id} objective={objective} disabled={disabled}
                        onEdit={() => editObjective(objective)}
                        onLink={() => setLinkingObjective(objective)}
                        onOpportunity={onboardingCoach ? undefined : () => setOpportunityEditor({ objectiveId: objective.id })}
                        onArchive={() => openArchive(objective)} />
                    ))}
                    <Button className="onboarding-priority-add" icon="plus" disabled={disabled}
                      aria-label={`Agregar prioridad en ${label}`} onClick={() => addObjective(type)} />
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : loading ? <ViewSkeleton kind="board" columns={4} label="Prioridades" /> : null}
      </section>
      <OpportunityEditor request={opportunityEditor} onClose={() => setOpportunityEditor(null)}
        onSaved={() => { setOpportunityEditor(null); setOpportunityRevision((value) => value + 1); }} />
      {editorOpen ? (
        <dialog ref={editorDialog} className="modal-card objective-editor-dialog" aria-labelledby="objective-editor-title"
          onCancel={(event) => { if (saving) event.preventDefault(); }} onClose={resetDraft}>
          <header className="modal-head">
            <h2 id="objective-editor-title">{editingId ? "Editar Prioridad" : `Nueva Prioridad · ${objectiveTypeLabel(draft.objectiveType)}`}</h2>
            <Button icon="close" square aria-label="Cerrar diálogo" disabled={saving} onClick={() => editorDialog.current?.close()} />
          </header>
          <div className="objectives-editor-grid">
            <label className="field"><span>Nombre</span>
              <input autoFocus placeholder="Empresa, industria o cargo" value={draft.objectiveName}
                onChange={(event) => setDraft({ ...draft, objectiveName: event.target.value })} />
            </label>
            <label className="field"><span>Categoría</span>
              <select value={draft.objectiveType} onChange={(event) => setDraft({ ...draft, objectiveType: event.target.value as ObjectiveType })}>
                {OBJECTIVE_PAGE_TYPES.map((type) => <option key={type} value={type}>{objectiveTypeLabel(type)}</option>)}
              </select>
            </label>
            <label className="contact-editor-toggle objectives-active-toggle"><span>Activo</span>
              <input checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} type="checkbox" />
              <i aria-hidden="true" />
            </label>
          </div>
          <label className="field objectives-description-field"><span>Descripción</span>
            <textarea placeholder="Opcional" value={draft.objectiveDescription}
              onChange={(event) => setDraft({ ...draft, objectiveDescription: event.target.value })} />
          </label>
          {message ? <p className="form-error priority-feedback" role="alert">{message}</p> : null}
          <footer className="modal-actions">
            <Button disabled={saving} onClick={() => editorDialog.current?.close()}>Cancelar</Button>
            <Button disabled={!draft.objectiveName.trim() || saving} onClick={() => void submitDraft()} tone="primary">
              {saving ? "Guardando..." : editingId ? "Guardar cambios" : "Crear Prioridad"}
            </Button>
          </footer>
        </dialog>
      ) : null}
      {archiving ? (
        <dialog ref={archiveDialog} className="modal-card priority-archive-dialog"
          aria-labelledby="priority-archive-title" aria-describedby="priority-archive-copy"
          onCancel={event => { if (archivePending.current) event.preventDefault(); }}
          onClose={() => { setArchiving(null); setArchiveError(""); }}>
          <h2 id="priority-archive-title">{`¿Archivar “${archiving.objective_name}”?`}</h2>
          <p id="priority-archive-copy">Dejará de aparecer entre tus prioridades activas. Sus vínculos se conservan.</p>
          {archiveError ? <p className="form-error priority-feedback" role="alert">{archiveError}</p> : null}
          <footer className="modal-actions">
            <Button autoFocus disabled={saving} onClick={() => archiveDialog.current?.close()}>Cancelar</Button>
            <Button tone="primary" disabled={saving} onClick={() => void confirmArchive()}>Archivar</Button>
          </footer>
        </dialog>
      ) : null}
      <ObjectiveContactLinkDialog
        objective={linkingObjective}
        onClose={() => setLinkingObjective(null)}
        onSaved={() => {
          setLinkingObjective(null);
          setMessage(priorityText.linked);
          void loadObjectives();
        }}
      />
      </> : null}
      {showOpportunities && !onboardingCoach ? <div hidden={!cycleReady}>
        <OpportunityBoard revision={opportunityRevision} enabled={cycleReady} />
      </div> : null}
    </div>
    </>
  );
}

function groupObjectives(objectives: ObjectiveRow[]) {
  const grouped = new Map<ObjectiveType, ObjectiveRow[]>();
  for (const objective of objectives) {
    const current = grouped.get(objective.objective_type) ?? [];
    current.push(objective);
    grouped.set(objective.objective_type, current);
  }
  for (const rows of grouped.values()) {
    rows.sort((a, b) => a.objective_name.localeCompare(b.objective_name, "es", { sensitivity: "base" }));
  }
  return grouped;
}

function PriorityActionChip({ objective, disabled, onEdit, onLink, onOpportunity, onArchive }: {
  objective: ObjectiveRow;
  disabled: boolean;
  onEdit: () => void;
  onLink?: () => void;
  onOpportunity?: () => void;
  onArchive?: () => void;
}) {
  return <Menu.Root modal={false}>
    <Menu.Trigger asChild disabled={disabled}>
      <button type="button" className="priority-context-chip objective-chip onboarding-priority-chip">
        {objective.objective_name}
      </button>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className="priority-context-menu" align="start" sideOffset={7} collisionPadding={8}
        aria-label={`Acciones de ${objective.objective_name}`}>
        <Menu.Item className="priority-context-item" onSelect={onEdit}><Icon name="edit" /> Editar</Menu.Item>
        {onLink ? <Menu.Item className="priority-context-item" onSelect={onLink}><Icon name="link" /> Vincular contactos</Menu.Item> : null}
        {onOpportunity ? <Menu.Item className="priority-context-item" onSelect={onOpportunity}><Icon name="target" /> Crear oportunidad</Menu.Item> : null}
        {onArchive ? <>
          <Menu.Separator className="priority-context-separator" />
          <Menu.Item className="priority-context-item priority-context-archive" onSelect={onArchive}><Icon name="trash" /> Archivar</Menu.Item>
        </> : null}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}
function ObjectiveContactLinkDialog({
  objective,
  onClose,
  onSaved
}: {
  objective: ObjectiveRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [resolvedId, setResolvedId] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!objective) return;
    let active = true;
    setLoading(true);
    setReadError(false);
    setMessage("");
    setQuery("");
    Promise.all([readAllActiveContacts(true), readContactIdsForObjective(objective.id)])
      .then(([contactRows, linkedIds]) => {
        if (!active) return;
        setContacts(contactRows);
        setSelectedContactIds(new Set(linkedIds));
        setResolvedId(objective.id);
      })
      .catch((error) => {
        if (!active) return;
        setReadError(true);
        setMessage(priorityError("loadLinks", error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [objective, retry]);

  const filteredContacts = useMemo(() => {
    const cleanQuery = normalizeSearch(query);
    const base = cleanQuery ? contacts.filter((contact) => normalizeSearch(contactSearchText(contact)).includes(cleanQuery)) : contacts;
    return [...base]
      .sort((a, b) => compareContactsForObjectivePicker(a, b, selectedContactIds))
      .slice(0, 80);
  }, [contacts, query, selectedContactIds]);

  if (!objective) return null;
  const pendingRead = loading || (!readError && resolvedId !== objective.id);
  const readable = resolvedId === objective.id;

  function toggleContact(contactId: string) {
    setSelectedContactIds((current) => {
      const next = new Set(current);
      if (next.has(contactId)) next.delete(contactId);
      else next.add(contactId);
      return next;
    });
  }

  async function saveLinks() {
    if (!objective) return;
    setSaving(true);
    setMessage("");
    try {
      await setObjectiveContactAssignments({
        objectiveId: objective.id,
        contactIds: Array.from(selectedContactIds)
      });
      onSaved();
    } catch (error) {
      setMessage(priorityError("saveLinks", error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card objective-link-dialog" role="dialog" aria-modal="true" aria-labelledby="objective-link-title">
        <header className="modal-head">
          <div>
            <h2 id="objective-link-title">Vincular contactos</h2>
            <p>{objective.objective_name}</p>
          </div>
          <Button icon="close" square aria-label="Cerrar sin guardar" onClick={onClose} />
        </header>

        <div className="objective-link-search contacts-quick-search">
          <Icon name="search" />
          <input
            aria-label="Buscar contactos"
            disabled={pendingRead || readError || saving}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscador universal"
            value={query}
          />
        </div>

        <div className="objective-link-summary">
          {readable ? `${selectedContactIds.size} vinculados` : pendingRead ? <ViewSkeleton kind="inline" label="Contactos vinculados" /> : null}
        </div>

        <div className="objective-link-list">
          {!readable && pendingRead ? <ViewSkeleton kind="list" label="Contactos vinculables" /> : null}
          {readable && filteredContacts.length ? (
            filteredContacts.map((contact) => {
              const checked = selectedContactIds.has(contact.id);
              return (
                <button
                  className={`objective-link-row ${checked ? "selected" : ""}`}
                  disabled={saving || pendingRead || readError}
                  key={contact.id}
                  onClick={() => toggleContact(contact.id)}
                  type="button"
                >
                  <span className={`objective-link-check ${checked ? "checked" : ""}`}>
                    {checked ? <Icon name="check" /> : null}
                  </span>
                  <span>
                    <strong>{contact.display_name || "Contacto sin nombre"}</strong>
                    <em>{contactCaption(contact)}</em>
                  </span>
                </button>
              );
            })
          ) : null}
          {readable && !pendingRead && !readError && !filteredContacts.length ? <EmptyValue>sin coincidencias</EmptyValue> : null}
        </div>

        {message ? <div className="modal-message form-error priority-feedback" role="alert">{message}</div> : null}
        {readError ? <Button disabled={loading} onClick={() => setRetry(value => value + 1)}>Reintentar</Button> : null}

        <footer className="modal-actions">
          <Button onClick={onClose}>Cancelar</Button>
          <Button disabled={pendingRead || readError || !readable || saving} onClick={saveLinks} tone="primary">
            {saving ? "Guardando..." : "Cerrar"}
          </Button>
        </footer>
      </section>
    </div>
  );
}

function contactSearchText(contact: ContactRow) {
  return [
    contact.display_name,
    contact.company,
    contact.role,
    contact.networking_status,
    ...(contact.contact_emails ?? []).map((email) => email.email),
    ...(contact.contact_phones ?? []).map((phone) => phone.phone)
  ].join(" ");
}

function contactCaption(contact: ContactRow) {
  const firstMethod = joinCompact([(contact.contact_emails ?? [])[0]?.email, (contact.contact_phones ?? [])[0]?.phone], " · ");
  return joinCompact([formatContactCompanyRole(contact.company, contact.role), firstMethod], " · ") || "sin datos";
}

function normalizeSearch(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function compareContactsForObjectivePicker(a: ContactRow, b: ContactRow, selectedContactIds: Set<string>) {
  const selectedA = selectedContactIds.has(a.id);
  const selectedB = selectedContactIds.has(b.id);
  if (selectedA !== selectedB) return selectedA ? -1 : 1;
  return (a.display_name || "").localeCompare(b.display_name || "", "es", { sensitivity: "base" });
}
