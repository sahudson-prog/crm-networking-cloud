"use client";

import Link from "next/link";
import { Coffee, Plus, Users } from "lucide-react";
import type { DragEvent, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { deactivateContacts, NETWORKING_STATUSES, updateContactFlags, updateContactNetworkingStatus } from "../lib/contactActions";
import { DEFAULT_CONTACT_FILTERS, filterContacts, headhunterDomainsForContact, objectiveOptionsForContacts, type ContactFilters } from "../lib/contactFilters";
import { triggerCoachRuleReviewForContacts } from "../lib/coachRuleTriggers";
import { cleanContactCompany, cleanContactRole, joinCompact, statusClass } from "../lib/format";
import { readHeadhunterCompanyMaster } from "../lib/headhunterCompanyActions";
import { addObjectiveAssignmentsToContacts, objectiveTypeLabel, readObjectives } from "../lib/cycleObjectiveActions";
import {
  resolveHeadhunterCompany,
  type HeadhunterCompanyMasterRow,
  type HeadhunterCompanyResolution
} from "../lib/headhunterCompanyMaster";
import type { ContactListRow, ObjectiveRow } from "../lib/readModel";
import { ContactDeactivationButton } from "./ContactDeactivationButton";
import { ContactDeactivationConfirmDialog } from "./ContactDeactivationConfirmDialog";
import { ContactImportButton } from "./ContactImportDialog";
import { ContactEditorDialog } from "./ContactEditorDialog";
import { useWorkspace } from "./WorkspaceState";
import { ContactCoffeeDate, useCoffeeHistory } from "./ContactCoffeeDate";
import { ContactFilterControls } from "./ContactFilterControls";
import { CompaniesTable } from "./CompaniesTable";
import { formatLastInteractionAge } from "./ContactInteractionAge";
import { StatusBadge } from "./StatusBadge";
import { Button } from "./ui/Button";
import { TableSortHeader as SortHeader } from "./ui/TableSortHeader";
import { EmptyValue } from "./ui/EmptyValue";
import { Icon, type IconName } from "./ui/Icon";
import { StatusBoard, StatusBoardCard, type BoardDropTarget } from "./ui/StatusBoard";
import { boardMoves, moveContactCard } from "../lib/boardMoves";
import { useBoardMoves } from "../lib/useBoardMoves";
import { OperationStatus } from "./ui/OperationStatus";
import type { OperationState } from "../lib/operationState";

type ContactTableProps = {
  readState?: OperationState;
  contacts: ContactListRow[];
  onReload?: () => Promise<void> | void;
  view?: "all" | "states" | "contacts";
  tutorial?: "list" | "board";
  onStatusSaved?: (change: { previous: string; next: string }) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  afterStates?: (contacts: ReadonlyMap<string, string>) => ReactNode;
};

type SortKey = "name" | "companyRole" | "status" | "daysSince";
type SortDirection = "asc" | "desc";

type SortState = {
  key: SortKey;
  direction: SortDirection;
};

type ContactBoardCard = {
  id: string;
  contactIds: string[];
  contacts: ContactListRow[];
  primaryContact: ContactListRow;
  title: string;
  subtitle: string;
  status: string;
  isHeadhunterGroup: boolean;
  extraCount: number;
};

export function ContactTable({ contacts, onReload, view = "all", tutorial, onStatusSaved, onBusyChange, afterStates, readState = { resolved: true } }: ContactTableProps) {
  const currentWorkspace=useWorkspace();
  const workspace=tutorial ? null : currentWorkspace;
  const scope=view === "states" ? "states" : "contacts";
  const [localQuery, setLocalQuery] = useState("");
  const quickQuery=workspace?.filters[scope].query ?? localQuery;
  const setQuickQuery=(query:string)=>workspace?workspace.setFilters(s=>({...s,[scope]:{...s[scope],query}})):setLocalQuery(query);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [localFilters, setLocalFilters] = useState<ContactFilters>(DEFAULT_CONTACT_FILTERS);
  const filters=workspace?.filters[scope].filters ?? localFilters;
  const setFilters=(filters:ContactFilters)=>workspace?workspace.setFilters(s=>({...s,[scope]:{...s[scope],filters}})):setLocalFilters(filters);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedCompanies, setSelectedCompanies] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState("Pendiente");
  const [bulkObjectiveIds, setBulkObjectiveIds] = useState<string[]>([]);
  const [sort, setSort] = useState<SortState>({ key: "name", direction: "asc" });
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const [bulkApplying, setApplying] = useState(false);
  const cardMoves = useBoardMoves("contact:");
  const applying = bulkApplying || cardMoves.pending.size > 0;
  const savingBoardIds = cardMoves.pending;
  const operationState: OperationState = {
    resolved: readState.resolved,
    busy: readState.busy || applying,
    confirming: Boolean(readState.confirming || applying),
    error: readState.error || (cardMoves.failed ? "No pudimos confirmar todos los movimientos. Reintenta la lectura antes de volver a mover." : feedbackError ? feedback : ""),
    onRetry: () => { void Promise.all(cardMoves.moves.filter(move => move.phase === "error").map(move => boardMoves.reconcile(move.key)))
      .then(() => { setFeedbackError(false); readState.onRetry?.(); if (!readState.onRetry) void onReload?.(); }); }
  };
  const optimisticBoardStatuses = cardMoves.optimistic;
  const attemptedConfirmations = useRef(new Set<object>());
  const [draggingContactId, setDraggingContactId] = useState("");
  const [boardDropTarget, setBoardDropTarget] = useState<BoardDropTarget | null>(null);
  const [headhuntersGrouped, setHeadhuntersGrouped] = useState(false);
  const [showGroupConfirm, setShowGroupConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [contactEditorOpen, setContactEditorOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactListRow | null>(null);
  const [headhunterMaster, setHeadhunterMaster] = useState<HeadhunterCompanyMasterRow[] | null>(null);
  const [allObjectives, setAllObjectives] = useState<ObjectiveRow[]>([]);

  const visibleContacts = useMemo(
    () => contacts.map((contact) => {
      const optimisticStatus = optimisticBoardStatuses[contact.id];
      if (!optimisticStatus || optimisticStatus === contact.networking_status) return contact;
      return { ...contact, networking_status: optimisticStatus };
    }),
    [contacts, optimisticBoardStatuses]
  );
  const filtered = useMemo(() => filterContacts(visibleContacts, quickQuery, filters), [filters, quickQuery, visibleContacts]);
  const objectiveOptions = useMemo(
    () => allObjectives.length ? allObjectives : objectiveOptionsForContacts(visibleContacts),
    [allObjectives, visibleContacts]
  );
  const companyFiltered = useMemo(() => view === "contacts" && selectedCompanies.size
    ? filtered.filter(contact => selectedCompanies.has(cleanContactCompany(contact.company))) : filtered,
  [filtered, selectedCompanies, view]);
  const sortedContacts = useMemo(() => sortContacts(companyFiltered, sort), [companyFiltered, sort]);
  const boardCards = useMemo(() => buildContactBoardCards(sortedContacts, headhuntersGrouped), [headhuntersGrouped, sortedContacts]);
  const boardCardsByStatus = useMemo(() => groupBoardCardsByStatus(boardCards), [boardCards]);
  const boardCardsById = useMemo(() => new Map(boardCards.map((card) => [card.id, card])), [boardCards]);
  // The timeline follows the actual card roster, including search, filters, grouping and optimistic status.
  const boardContactStatuses = useMemo(() => {
    const statuses = new Map<string, string>();
    if (afterStates && view === "states") {
      for (const card of boardCards) statuses.set(card.primaryContact.id, card.status);
    }
    return statuses;
  }, [afterStates, boardCards, view]);
  const pendingBoardIds = cardMoves.pending;
  const headhunterResolutionByContact = useMemo(
    () => buildHeadhunterResolutionMap(sortedContacts, headhunterMaster),
    [headhunterMaster, sortedContacts]
  );
  const selectedCount = selectedIds.size;

  useEffect(() => {
    let active = true;
    readHeadhunterCompanyMaster()
      .then((rows) => {
        if (active) setHeadhunterMaster(rows);
      })
      .catch(() => {
        if (active) setHeadhunterMaster(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    readObjectives({ activeOnly: true })
      .then((rows) => {
        if (active) setAllObjectives(rows);
      })
      .catch(() => {
        if (active) setAllObjectives([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => { boardMoves.acknowledgeRead("contact:", new Map(contacts.map(row => [row.id, row.networking_status]))); }, [contacts]);
  useEffect(() => {
    if (!tutorial || !onStatusSaved) return;
    for (const move of cardMoves.moves) {
      const confirmation = move.confirmation;
      if (!confirmation || attemptedConfirmations.current.has(confirmation)) continue;
      attemptedConfirmations.current.add(confirmation);
      void onStatusSaved({ previous: confirmation.previous, next: confirmation.actual })
        .then(() => boardMoves.acknowledgeConfirmation(move.key, confirmation))
        .catch(() => { /* The tutorial owns progress-save feedback and retry, not another contact write. */ });
    }
  }, [cardMoves.moves, onStatusSaved, tutorial]);
  useEffect(() => { onBusyChange?.(pendingBoardIds.size > 0 || savingBoardIds.size > 0 || contactEditorOpen); }, [pendingBoardIds.size, savingBoardIds.size, contactEditorOpen, onBusyChange]);

  function toggleSelected(contactId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(contactId);
      else next.delete(contactId);
      return next;
    });
  }

  function selectVisible() {
    setSelectedIds(new Set(sortedContacts.map((contact) => contact.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function applyBulkFlags(flags: { networkingFocus?: boolean; isHeadhunter?: boolean }) {
    if (!selectedCount || applying) return;
    setFeedbackError(false);
    setApplying(true);
    setFeedback("");
    try {
      const affectedIds = Array.from(selectedIds);
      for (const contactId of affectedIds) {
        await updateContactFlags(contactId, { ...flags, source: "contacts_bulk", reviewCoach: false });
      }
      await triggerCoachRuleReviewForContacts(affectedIds, "contacts_bulk_flags");
      setFeedback("Cambios guardados.");
      clearSelection();
      await onReload?.();
    } catch (error) {
      setFeedbackError(true);
      setFeedback(error instanceof Error ? error.message : "No pude guardar los cambios.");
    } finally {
      setApplying(false);
    }
  }

  async function applyBulkStatus() {
    if (!selectedCount || !bulkStatus || applying) return;
    setFeedbackError(false);
    setApplying(true);
    setFeedback("");
    try {
      const affectedIds = Array.from(selectedIds);
      for (const contactId of affectedIds) {
        await updateContactNetworkingStatus(contactId, bulkStatus, "contacts_bulk", { reviewCoach: false });
      }
      await triggerCoachRuleReviewForContacts(affectedIds, "contacts_bulk_status");
      setFeedback("Estado guardado.");
      clearSelection();
      await onReload?.();
    } catch (error) {
      setFeedbackError(true);
      setFeedback(error instanceof Error ? error.message : "No pude guardar el estado.");
    } finally {
      setApplying(false);
    }
  }

  async function applyBulkObjectives() {
    if (!selectedCount || !bulkObjectiveIds.length || applying) return;
    setFeedbackError(false);
    setApplying(true);
    setFeedback("");
    try {
      const affectedIds = Array.from(selectedIds);
      const result = await addObjectiveAssignmentsToContacts({
        contactIds: affectedIds,
        objectiveIds: bulkObjectiveIds,
        source: "user"
      });
      setFeedback(result.insertedAssignments ? "Objetivos guardados." : "Los objetivos ya estaban asignados.");
      setBulkObjectiveIds([]);
      clearSelection();
      await onReload?.();
    } catch (error) {
      setFeedbackError(true);
      setFeedback(error instanceof Error ? error.message : "No pude guardar los objetivos.");
    } finally {
      setApplying(false);
    }
  }

  async function applyBulkDelete() {
    if (!selectedCount || applying) return;
    setFeedbackError(false);
    setApplying(true);
    setFeedback("");
    try {
      const result = await deactivateContacts(Array.from(selectedIds), "contacts_bulk");
      setFeedback(`${result.count} contacto${result.count === 1 ? " eliminado" : "s eliminados"}.`);
      clearSelection();
      setShowDeleteConfirm(false);
      await onReload?.();
    } catch (error) {
      setFeedbackError(true);
      setFeedback(error instanceof Error ? error.message : "No pude eliminar los contactos.");
    } finally {
      setApplying(false);
    }
  }

  function applyBoardStatus(cardId: string, nextStatus: string) {
    const card = boardCardsById.get(cardId);
    setDraggingContactId("");
    setBoardDropTarget(null);
    if (!card || bulkApplying) return;

    const currentStatus = card.status;
    if (currentStatus === nextStatus) return;

    const originalContacts = card.contactIds
      .map((contactId) => contacts.find((item) => item.id === contactId))
      .filter((contact): contact is ContactListRow => Boolean(contact));

    setFeedback("");
    for (const contact of originalContacts) {
      try {
        void moveContactCard(contact.id, nextStatus, Boolean(tutorial)).catch(() => { setFeedbackError(true); setFeedback("No pude iniciar el movimiento. Reintenta la lectura."); });
      } catch { setFeedbackError(true); setFeedback("No pude iniciar el movimiento. Reintenta la lectura."); }
    }
  }

  function toggleSort(key: SortKey) {
    setSort((current) => {
      if (current.key !== key) return { key, direction: key === "daysSince" ? "desc" : "asc" };
      return { key, direction: current.direction === "asc" ? "desc" : "asc" };
    });
  }

  return (
    <>
      {!workspace && !tutorial ? <ContactFilterControls
        filters={filters}
        filtersOpen={filtersOpen}
        objectiveOptions={objectiveOptions}
        quickQuery={quickQuery}
        summary={`Mostrando ${filtered.length} de ${contacts.length} contactos`}
        onFiltersChange={setFilters}
        onFiltersOpenChange={setFiltersOpen}
        onQuickQueryChange={setQuickQuery}
      /> : null}
      <section className={`panel contacts-workspace ${view === "all" ? "" : "functional-block"} ${tutorial ? `onboarding-contacts-${tutorial}` : ""}`}>
        <div className="panel-header contacts-header">
          <div>
            <h2 className="panel-title">{view === "states" ? <Coffee aria-hidden="true" /> : view === "contacts" ? <Users aria-hidden="true" /> : null}{view === "states" ? "Estados de networking" : "Contactos"}<OperationStatus label="Contactos" {...operationState} /></h2>
          </div>
        </div>

      <div className="contacts-status-toolbar">
        {view !== "contacts" && !tutorial ? <Button
          icon={headhuntersGrouped ? "users" : "circleDot"}
          onClick={() => {
            if (headhuntersGrouped) {
              setHeadhuntersGrouped(false);
              return;
            }
            setShowGroupConfirm(true);
          }}
        >
          {headhuntersGrouped ? "Desagrupar Headhunters" : "Agrupar Headhunters"}
        </Button> : null}
        {view !== "states" ? <div className="contacts-import-actions">
          {tutorial ? <ContactImportButton label="Importar" onClosed={() => void onReload?.()} /> : null}
          <Button onClick={() => { setEditingContact(null); setContactEditorOpen(true); }}><Plus aria-hidden="true" size={16} />Crear contacto</Button>
          {!tutorial ? <ContactImportButton onImported={() => void onReload?.()} /> : <span className="meta">Todo lo que cargues queda guardado de verdad.</span>}
        </div> : null}
      </div>

      {view !== "contacts" ? <ContactStatusBoard
        tutorial={Boolean(tutorial)}
        cardsByStatus={boardCardsByStatus}
        draggingContactId={draggingContactId}
        dropTarget={boardDropTarget}
        pendingContactIds={pendingBoardIds}
        savingContactIds={savingBoardIds}
        onDragEnd={() => {
          setDraggingContactId("");
          setBoardDropTarget(null);
        }}
        onDragStart={(contactId) => {
          setDraggingContactId(contactId);
          setBoardDropTarget(null);
        }}
        onDropContact={applyBoardStatus}
        onDropTargetChange={setBoardDropTarget}
      /> : null}

      {view !== "states" ? <>
      <div className="contacts-bulk-bar">
        <div className="contacts-selection-summary">
          <strong>{sortedContacts.length}</strong> contactos en tabla · <strong>{selectedCount}</strong> seleccionados
        </div>
        <div className="contacts-bulk-toolbox" aria-label="Acciones masivas">
          <BulkToolGroup label="Seleccionar">
            <IconToolButton
              disabled={!sortedContacts.length || applying}
              icon="checkbox"
              label="Seleccionar todos los contactos visibles"
              onClick={selectVisible}
            />
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="close"
              label="Limpiar seleccion"
              onClick={clearSelection}
            />
          </BulkToolGroup>
          <BulkToolGroup label="Foco">
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="userPlus"
              label="Marcar seleccion como foco"
              onClick={() => applyBulkFlags({ networkingFocus: true })}
            />
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="userMinus"
              label="Quitar foco a la seleccion"
              onClick={() => applyBulkFlags({ networkingFocus: false })}
            />
          </BulkToolGroup>
          <BulkToolGroup label="Headhunter">
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="circleDot"
              label="Marcar seleccion como headhunter"
              onClick={() => applyBulkFlags({ isHeadhunter: true })}
            />
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="users"
              label="Quitar marca headhunter a la seleccion"
              onClick={() => applyBulkFlags({ isHeadhunter: false })}
            />
          </BulkToolGroup>
          <BulkToolGroup label="Estado">
            <select
              aria-label="Estado networking para aplicar"
              className="compact-select contacts-bulk-status-select"
              disabled={!selectedCount || applying}
              value={bulkStatus}
              onChange={(event) => setBulkStatus(event.target.value)}
            >
              {NETWORKING_STATUSES.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
            <IconToolButton
              disabled={!selectedCount || applying}
              icon="check"
              label="Aplicar estado a la seleccion"
              onClick={applyBulkStatus}
              primary
            />
          </BulkToolGroup>
          <BulkToolGroup label="Objetivos">
            <BulkObjectiveSelect
              disabled={!selectedCount || applying}
              objectiveIds={bulkObjectiveIds}
              objectives={allObjectives}
              onChange={setBulkObjectiveIds}
            />
            <IconToolButton
              disabled={!selectedCount || applying || !bulkObjectiveIds.length}
              icon="check"
              label="Aplicar objetivos a la seleccion"
              onClick={applyBulkObjectives}
              primary
            />
          </BulkToolGroup>
          <BulkToolGroup label="Eliminar">
            <ContactDeactivationButton
              disabled={!selectedCount || applying}
              label="Eliminar contactos seleccionados"
              onClick={() => setShowDeleteConfirm(true)}
            />
          </BulkToolGroup>
        </div>
      </div>

      <div className="table-wrap contacts-table-wrap">
        <table className="table contacts-table">
          {(!tutorial || sortedContacts.length > 0) ? <thead>
            <tr>
              <th aria-label="Seleccionar" />
              <SortHeader label="Nombre" sortKey="name" current={sort} onSort={toggleSort} />
              <SortHeader label="Empresa / cargo" sortKey="companyRole" current={sort} onSort={toggleSort} />
              <SortHeader label="Estado" sortKey="status" current={sort} onSort={toggleSort} />
              <SortHeader label="Ultima interaccion" sortKey="daysSince" current={sort} onSort={toggleSort} />
            </tr>
          </thead> : null}
          <tbody>
            {sortedContacts.map((contact) => {
              return (
                <tr key={contact.id}>
                  <td>
                    <input
                      aria-label={`Seleccionar ${contact.display_name || "contacto"}`}
                      checked={selectedIds.has(contact.id)}
                      onChange={(event) => toggleSelected(contact.id, event.target.checked)}
                      type="checkbox"
                    />
                  </td>
                  <td>
                    {tutorial ? <button className="table-link contacts-name-link" type="button" onClick={() => { setEditingContact(contact); setContactEditorOpen(true); }}>{contact.display_name || "sin nombre"}</button> : <Link className="table-link contacts-name-link" href={`/contactos?contactId=${encodeURIComponent(contact.id)}`}>
                      {contact.display_name || <EmptyValue>sin nombre</EmptyValue>}
                    </Link>}
                  </td>
                  <td>{renderCompanyRole(contact, headhunterResolutionByContact.get(contact.id))}</td>
                  <td><StatusBadge status={contact.networking_status} /></td>
                  <td>{formatLastInteractionAge(contact.days_since_last_interaction, contact.last_interaction_at)}</td>
                </tr>
              );
            })}
            {!sortedContacts.length ? (
              <tr>
                <td colSpan={5}>
                  <div className="contacts-empty-state">{tutorial ? "Tu red comienza aquí. Crea o importa tu primer contacto." : "No hay contactos para los filtros actuales."}</div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      </> : null}
      {showGroupConfirm ? (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card contacts-group-dialog" role="dialog" aria-modal="true" aria-labelledby="contacts-group-title">
            <header className="modal-head">
              <div>
                <h2 id="contacts-group-title">Agrupar Headhunters</h2>
                <p>
                  Al agrupar tarjetas de contactos de una misma empresa headhunter en una sola tarjeta de empresa, mostraremos y actualizaremos el estado del contacto con estado más avanzado dentro del grupo.
                </p>
              </div>
              <Button icon="close" square aria-label="Cerrar" onClick={() => setShowGroupConfirm(false)} />
            </header>
            <footer className="modal-actions">
              <Button onClick={() => setShowGroupConfirm(false)}>Cancelar</Button>
              <Button
                icon="check"
                tone="primary"
                onClick={() => {
                  setHeadhuntersGrouped(true);
                  setShowGroupConfirm(false);
                }}
              >
                Agrupar
              </Button>
            </footer>
          </section>
        </div>
      ) : null}
      {showDeleteConfirm ? (
        <ContactDeactivationConfirmDialog
          busy={applying}
          contactCount={selectedCount}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={applyBulkDelete}
        />
      ) : null}
      </section>
      {view === "contacts" && !tutorial ? <CompaniesTable status={operationState} contacts={filtered} selected={selectedCompanies} onSelectionChange={setSelectedCompanies} /> : null}
      <ContactEditorDialog
        contact={editingContact}
        open={contactEditorOpen}
        onClose={() => setContactEditorOpen(false)}
        onSaved={() => {
          setContactEditorOpen(false);
          void onReload?.();
        }}
      />
      {view === "states" ? afterStates?.(boardContactStatuses) : null}
    </>
  );
}

function BulkToolGroup({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="contacts-bulk-group">
      <span>{label}</span>
      <div className="contacts-bulk-group-actions">{children}</div>
    </div>
  );
}

function IconToolButton({
  disabled,
  icon,
  label,
  onClick,
  primary = false
}: {
  disabled?: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className={`contacts-tool-button ${primary ? "primary" : ""}`}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon name={icon} />
    </button>
  );
}

function BulkObjectiveSelect({
  disabled,
  objectiveIds,
  objectives,
  onChange
}: {
  disabled?: boolean;
  objectiveIds: string[];
  objectives: ObjectiveRow[];
  onChange: (objectiveIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = new Set(objectiveIds);
  const sortedObjectives = useMemo(
    () => [...objectives].sort((left, right) => compareBulkObjectives(left, right, selected)),
    [objectives, objectiveIds]
  );

  function toggleObjective(objectiveId: string) {
    const next = new Set(objectiveIds);
    if (next.has(objectiveId)) next.delete(objectiveId);
    else next.add(objectiveId);
    onChange(Array.from(next));
  }

  return (
    <div className="contacts-bulk-objective-select">
      <button
        aria-expanded={open}
        className="compact-select contacts-bulk-objective-trigger"
        disabled={disabled || !objectives.length}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span>{objectiveIds.length ? `${objectiveIds.length} objetivo${objectiveIds.length === 1 ? "" : "s"}` : "Elegir objetivos"}</span>
      </button>
      {open && !disabled ? (
        <div className="contacts-bulk-objective-menu">
          {sortedObjectives.length ? sortedObjectives.map((objective) => {
            const active = selected.has(objective.id);
            return (
              <button
                className={active ? "active" : ""}
                key={objective.id}
                onClick={() => toggleObjective(objective.id)}
                type="button"
              >
                <span className="contacts-bulk-objective-name">
                  {active ? <Icon name="check" /> : null}
                  {objective.objective_name}
                </span>
                <span>{objectiveTypeLabel(objective.objective_type)}</span>
              </button>
            );
          }) : <p className="empty-value">sin objetivos</p>}
        </div>
      ) : null}
    </div>
  );
}

function ContactStatusBoard({
  tutorial = false,
  cardsByStatus,
  draggingContactId,
  dropTarget,
  onDragEnd,
  onDragStart,
  onDropContact,
  onDropTargetChange,
  pendingContactIds,
  savingContactIds
}: {
  tutorial?: boolean;
  cardsByStatus: Map<string, ContactBoardCard[]>;
  draggingContactId: string;
  dropTarget: BoardDropTarget | null;
  onDragEnd: () => void;
  onDragStart: (contactId: string) => void;
  onDropContact: (contactId: string, status: string) => void;
  onDropTargetChange: (target: BoardDropTarget | null) => void;
  pendingContactIds: Set<string>;
  savingContactIds: Set<string>;
}) {
  const coffeeHistory=useCoffeeHistory(!tutorial && Boolean(cardsByStatus.get("Agendado")?.length || cardsByStatus.get("Cita concretada")?.length || cardsByStatus.get("Agradecimiento enviado")?.length));
  return (
    <StatusBoard label="Tablero de estados networking" statuses={NETWORKING_STATUSES}
      cardsByStatus={cardsByStatus} draggingId={draggingContactId} dropTarget={dropTarget}
      onDragEnd={onDragEnd} onDragStart={onDragStart} onDropCard={onDropContact}
      onDropTargetChange={onDropTargetChange} columnClass={statusClass}
      renderHeader={(status, count) => <><StatusBadge status={status} /><strong>{count}</strong></>}
      renderCard={(card, events) => <ContactStatusCard card={card} dragging={draggingContactId === card.id}
        disableNavigation={tutorial} coffeeHistory={coffeeHistory}
        pending={card.contactIds.some((id) => pendingContactIds.has(id))}
        saving={card.contactIds.some((id) => savingContactIds.has(id))} {...events} />}
    />
  );
}

function ContactStatusCard({
  disableNavigation = false,
  coffeeHistory,
  card,
  dragging,
  onDragEnd,
  onDragOver,
  onDragStart,
  pending,
  saving
}: {
  disableNavigation?: boolean;
  coffeeHistory: ReturnType<typeof useCoffeeHistory>;
  card: ContactBoardCard;
  dragging: boolean;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragStart: (contactId: string) => void;
  pending: boolean;
  saving: boolean;
}) {
  return (
    <StatusBoardCard id={card.id}
      className={`${card.isHeadhunterGroup || card.primaryContact.is_headhunter ? "headhunter" : ""} ${card.isHeadhunterGroup ? "group" : ""}`}
      dragging={dragging} pending={pending} saving={saving}
      onDragEnd={onDragEnd} onDragOver={onDragOver} onDragStart={onDragStart}>
      <span className="contacts-status-card-icon" title={card.isHeadhunterGroup ? "Empresa headhunter" : card.primaryContact.is_headhunter ? "Headhunter" : "Contacto"}>
        <Icon name={card.isHeadhunterGroup || card.primaryContact.is_headhunter ? "circleDot" : "users"} />
      </span>
      <div className="contacts-status-card-main">
        {disableNavigation ? <strong className="contacts-status-card-title">{card.title || "sin nombre"}</strong> : <Link draggable={false} href={`/contactos?contactId=${encodeURIComponent(card.primaryContact.id)}`}>
          {card.title || "sin nombre"}
        </Link>}
        <span className={card.subtitle ? "" : "empty-value"}>{card.subtitle || "Sin empresa · Sin cargo"}</span>
      </div>
      {!disableNavigation&&!card.isHeadhunterGroup?<ContactCoffeeDate contact={card.primaryContact} status={card.status} history={coffeeHistory} variant="board"/>:null}
      {card.extraCount ? (
        <span
          className="contacts-status-card-tags"
          title={`${card.extraCount} contacto${card.extraCount === 1 ? "" : "s"} adicional${card.extraCount === 1 ? "" : "es"}`}
        >
          +{card.extraCount}
        </span>
      ) : null}
    </StatusBoardCard>
  );
}


function sortContacts(contacts: ContactListRow[], sort: SortState) {
  const factor = sort.direction === "asc" ? 1 : -1;
  return [...contacts].sort((left, right) => {
    const comparison = compareSortValue(sortValue(left, sort.key), sortValue(right, sort.key), sort.key);
    return comparison * factor;
  });
}

function compareBulkObjectives(left: ObjectiveRow, right: ObjectiveRow, selected: Set<string>) {
  const selectedComparison = Number(selected.has(right.id)) - Number(selected.has(left.id));
  if (selectedComparison) return selectedComparison;
  const typeComparison = objectiveTypeLabel(left.objective_type).localeCompare(objectiveTypeLabel(right.objective_type), "es", { sensitivity: "base" });
  if (typeComparison) return typeComparison;
  return left.objective_name.localeCompare(right.objective_name, "es", { sensitivity: "base" });
}

function buildContactBoardCards(contacts: ContactListRow[], groupHeadhunters: boolean) {
  if (!groupHeadhunters) return contacts.map(contactToBoardCard);

  const grouped = new Map<string, ContactListRow[]>();
  const directCards: ContactBoardCard[] = [];

  for (const contact of contacts) {
    const groupKey = contact.is_headhunter ? headhunterGroupKey(contact) : "";
    if (!groupKey) {
      directCards.push(contactToBoardCard(contact));
      continue;
    }
    if (!grouped.has(groupKey)) grouped.set(groupKey, []);
    grouped.get(groupKey)?.push(contact);
  }

  const groupedCards = Array.from(grouped.values()).flatMap((group) => {
    if (group.length < 2) return group.map(contactToBoardCard);
    const primaryContact = mostAdvancedContact(group);
    const company = cleanContactCompany(primaryContact.company);
    const domain = headhunterDomainsForContact(primaryContact)[0] ?? "";
    return [{
      id: `hh:${headhunterGroupKey(primaryContact)}`,
      contactIds: group.map((contact) => contact.id),
      contacts: group,
      primaryContact,
      title: `${primaryContact.display_name || company || domain || "Empresa headhunter"} +${group.length - 1}`,
      subtitle: company || domain || "Empresa headhunter",
      status: statusOrDefault(primaryContact.networking_status),
      isHeadhunterGroup: true,
      extraCount: group.length - 1
    }];
  });

  return [...directCards, ...groupedCards].sort((left, right) => {
    const statusComparison = compareSortValue(sortValue(left.primaryContact, "status"), sortValue(right.primaryContact, "status"), "status");
    if (statusComparison !== 0) return statusComparison;
    return left.title.localeCompare(right.title, "es", { sensitivity: "base" });
  });
}

function contactToBoardCard(contact: ContactListRow): ContactBoardCard {
  const company = cleanContactCompany(contact.company);
  const role = cleanContactRole(contact.role);
  return {
    id: contact.id,
    contactIds: [contact.id],
    contacts: [contact],
    primaryContact: contact,
    title: contact.display_name || "sin nombre",
    subtitle: joinCompact([company, role], ""),
    status: statusOrDefault(contact.networking_status),
    isHeadhunterGroup: false,
    extraCount: 0
  };
}

function groupBoardCardsByStatus(cards: ContactBoardCard[]) {
  return cards.reduce<Map<string, ContactBoardCard[]>>((acc, card) => {
    const status = statusOrDefault(card.status);
    if (!acc.has(status)) acc.set(status, []);
    acc.get(status)?.push(card);
    return acc;
  }, new Map());
}

function headhunterGroupKey(contact: ContactListRow) {
  const company = cleanContactCompany(contact.company).toLowerCase();
  if (company) return `company:${company}`;
  const domain = headhunterDomainsForContact(contact)[0];
  return domain ? `domain:${domain.toLowerCase()}` : "";
}

function mostAdvancedContact(contacts: ContactListRow[]) {
  return [...contacts].sort((left, right) => statusRank(right.networking_status) - statusRank(left.networking_status))[0] ?? contacts[0];
}

function statusOrDefault(status: string) {
  return NETWORKING_STATUSES.includes(status as typeof NETWORKING_STATUSES[number]) ? status : "Pendiente";
}

function statusRank(status: string) {
  const index = NETWORKING_STATUSES.indexOf(status as typeof NETWORKING_STATUSES[number]);
  return index >= 0 ? index : 0;
}

function sortValue(contact: ContactListRow, key: SortKey) {
  if (key === "name") return contact.display_name || "";
  if (key === "companyRole") return [cleanContactCompany(contact.company), cleanContactRole(contact.role)].join(" ");
  if (key === "status") return NETWORKING_STATUSES.indexOf(contact.networking_status as typeof NETWORKING_STATUSES[number]);
  return contact.days_since_last_interaction ?? Number.POSITIVE_INFINITY;
}

function compareSortValue(left: string | number, right: string | number, key: SortKey) {
  if (typeof left === "number" && typeof right === "number") {
    return left - right;
  }
  if (key === "daysSince") return 0;
  return String(left).localeCompare(String(right), "es", { sensitivity: "base" });
}

function renderCompanyRole(contact: ContactListRow, resolution: HeadhunterCompanyResolution | "master_unavailable" | undefined) {
  const company = cleanContactCompany(contact.company);
  const role = cleanContactRole(contact.role);
  const marker = renderHeadhunterMarker(contact, resolution);
  if (!company && !role) {
    return (
      <span className="contacts-company-role-with-marker">
        {marker}
        <span>
          <EmptyValue>Sin empresa</EmptyValue>
          <span className="contacts-company-role-separator"> · </span>
          <EmptyValue>Sin cargo</EmptyValue>
        </span>
      </span>
    );
  }
  return (
    <span className="contacts-company-role-with-marker">
      {marker}
      <span>{joinCompact([company, role])}</span>
    </span>
  );
}

function renderHeadhunterMarker(contact: ContactListRow, resolution: HeadhunterCompanyResolution | "master_unavailable" | undefined) {
  if (!contact.is_headhunter) return null;
  const state = headhunterMarkerState(contact, resolution);
  return (
    <span
      className={`contacts-headhunter-marker ${state.tone}`}
      title={state.title}
      aria-label={state.title}
    >
      <Icon name="circleDot" />
      {state.tone !== "ok" ? <i aria-hidden="true">!</i> : null}
    </span>
  );
}

function headhunterMarkerState(
  contact: ContactListRow,
  resolution: HeadhunterCompanyResolution | "master_unavailable" | undefined
) {
  if (resolution === "master_unavailable") {
    return {
      title: "Headhunter: maestro no disponible o sin empresas cargadas.",
      tone: "attention"
    };
  }
  if (!resolution) {
    return {
      title: "Headhunter: falta revisar empresa en el maestro.",
      tone: "attention"
    };
  }
  if (resolution.status === "matched_company") {
    return {
      title: `Headhunter: empresa reconocida como ${resolution.company.displayName}.`,
      tone: "ok"
    };
  }
  if (resolution.status === "matched_domain") {
    return {
      title: `Headhunter: dominio reconocido; falta completar empresa como ${resolution.company.displayName}.`,
      tone: "attention"
    };
  }
  if (resolution.status === "company_mismatch") {
    return {
      title: "Headhunter: la empresa escrita no coincide con el maestro.",
      tone: "attention"
    };
  }
  if (resolution.status === "ambiguous") {
    return {
      title: "Headhunter: hay mas de una empresa posible para sus dominios.",
      tone: "attention"
    };
  }
  return {
    title: "Headhunter: seleccionar o crear empresa headhunter.",
    tone: "attention"
  };
}

function buildHeadhunterResolutionMap(contacts: ContactListRow[], master: HeadhunterCompanyMasterRow[] | null) {
  const result = new Map<string, HeadhunterCompanyResolution | "master_unavailable">();
  for (const contact of contacts) {
    if (!contact.is_headhunter) continue;
    if (!master?.length) {
      result.set(contact.id, "master_unavailable");
      continue;
    }
    result.set(contact.id, resolveHeadhunterCompany(contact, master));
  }
  return result;
}
