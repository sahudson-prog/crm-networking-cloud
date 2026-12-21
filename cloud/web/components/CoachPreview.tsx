"use client";

import { createPortal } from "react-dom";
import { CoachMokaAvatar } from "./CoachMokaAvatar";
import { CoachFace } from "./CoachIcon";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { TodoRow } from "../lib/readModel";
import type { InteractionRow } from "../lib/readModel";
import { dismissCoachTodos, executeCoachTodos } from "../lib/coachActions";
import { reviewNetworkingStatusSuggestions } from "../lib/coachRuleEngine";
import {
  buildCoachDetail,
  buildCoachSummary,
  buildInteractionsByEvidenceId,
  compactSummaryName,
  findEvidenceInteraction,
  formatCoachDate,
  parseCoachEvidence,
  parseCoachState,
  shortContactName
} from "../lib/coachText";
import { statusClass } from "../lib/format";
import { CoachActionLogDialog } from "./CoachActionLogDialog";
import { CoachConfigDialog } from "./CoachConfigDialog";
import { Button } from "./ui/Button";

type CoachSuggestionsProps = {
  mode?: "suggestions";
  todos: TodoRow[];
  total: number;
  contactId?: string;
  variant?: "dashboard" | "contact";
  avatar?: "moka";
  botSize?: "normal" | "mini";
  maxVisible?: number;
  interactions?: InteractionRow[];
  onExecuted?: () => void;
};

type CoachOnboardingProps = {
  mode: "onboarding";
  botSize?: "normal" | "mini";
  children: ReactNode;
  exitLabel?: string;
  nextDisabled?: boolean;
  nextLabel?: string;
  onBack?: () => void;
  onExit?: () => void;
  onNext?: () => void;
  progress?: string;
  title?: string;
};

type CoachModuleProps = CoachSuggestionsProps | CoachOnboardingProps;

export function CoachPreview(props: CoachSuggestionsProps) {
  return <CoachModule {...props} />;
}

export function CoachModule(props: CoachModuleProps) {
  if (props.mode === "onboarding") return <CoachOnboardingContent {...props} />;
  return <CoachSuggestionsContent {...props} />;
}

function CoachSuggestionsContent({
  todos,
  total,
  contactId,
  variant = "dashboard",
  avatar,
  botSize = "normal",
  maxVisible = 4,
  interactions = [],
  onExecuted
}: CoachSuggestionsProps) {
  const visibleTodos = useMemo(
    () => sortTodosByDate(contactId ? todos.filter((todo) => todo.object_id === contactId) : todos),
    [contactId, todos]
  );
  const count = contactId ? visibleTodos.length : total;
  const interactionsByEvidenceId = buildInteractionsByEvidenceId(interactions);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isExecuting, setIsExecuting] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [showIndividualSuggestions, setShowIndividualSuggestions] = useState(false);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  const selectedTodos = useMemo(
    () => visibleTodos.filter((todo) => selectedIds.has(todo.id)),
    [selectedIds, visibleTodos]
  );
  const groupedTodos = useMemo(() => groupCoachTodos(visibleTodos), [visibleTodos]);
  const shouldGroupSuggestions = !showIndividualSuggestions && groupedTodos.length > 0;

  useEffect(() => {
    setSelectedIds((previous) => {
      const visibleIds = new Set(visibleTodos.map((todo) => todo.id));
      return new Set(Array.from(previous).filter((id) => visibleIds.has(id)));
    });
  }, [visibleTodos]);

  useEffect(() => {
    setExpandedGroupIds((previous) => {
      const groupIds = new Set(groupedTodos.map((group) => group.id));
      return new Set(Array.from(previous).filter((id) => groupIds.has(id)));
    });
  }, [groupedTodos]);

  function toggleTodo(todoId: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(todoId)) next.delete(todoId);
      else next.add(todoId);
      return next;
    });
  }

  function toggleTodos(todoIds: string[]) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      const allSelected = todoIds.every((todoId) => next.has(todoId));
      for (const todoId of todoIds) {
        if (allSelected) next.delete(todoId);
        else next.add(todoId);
      }
      return next;
    });
  }

  function toggleGroup(groupId: string) {
    setExpandedGroupIds((previous) => {
      const next = new Set(previous);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  async function executeSelected() {
    if (!selectedTodos.length) return;
    setIsExecuting(true);
    setFeedback("");
    try {
      const result = await executeCoachTodos(selectedTodos);
      const parts = [`Ejecutadas: ${result.executed}`];
      if (result.unsupported) parts.push(`omitidas: ${result.unsupported}`);
      if (result.errors.length) parts.push(`errores: ${result.errors.length}`);
      setFeedback(parts.join(" - "));
      setSelectedIds(new Set());
      onExecuted?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "No pude ejecutar las sugerencias.");
    } finally {
      setIsExecuting(false);
    }
  }

  async function dismissSelected() {
    if (!selectedTodos.length) return;
    setIsExecuting(true);
    setFeedback("");
    try {
      const result = await dismissCoachTodos(selectedTodos);
      const parts = [`Descartadas: ${result.dismissed}`];
      if (result.errors.length) parts.push(`errores: ${result.errors.length}`);
      setFeedback(parts.join(" - "));
      setSelectedIds(new Set());
      onExecuted?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "No pude descartar las sugerencias.");
    } finally {
      setIsExecuting(false);
    }
  }

  async function reviewSuggestions() {
    setIsExecuting(true);
    setFeedback("");
    try {
      const result = await reviewNetworkingStatusSuggestions();
      const parts = [
        `Nuevas: ${result.created}`,
        `vigentes: ${result.kept}`,
        `cerradas: ${result.closed}`
      ];
      if (result.autoExecuted) parts.push(`autoejecutadas: ${result.autoExecuted}`);
      if (result.skipped) parts.push(`omitidas: ${result.skipped}`);
      if (result.errors.length) parts.push(`errores: ${result.errors.length}`);
      setFeedback(parts.join(" - "));
      setSelectedIds(new Set());
      onExecuted?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "No pude buscar nuevas sugerencias.");
    } finally {
      setIsExecuting(false);
    }
  }

  const actions = (
    <div className="toolbar coach-actions" aria-label="Acciones del Coach IA">
      <Button
        disabled={!selectedTodos.length || isExecuting}
        icon="check"
        onClick={executeSelected}
        square
        tone="primary"
        aria-label="Ejecutar sugerencias seleccionadas"
      />
      <Button
        disabled={!selectedTodos.length || isExecuting}
        icon="close"
        onClick={dismissSelected}
        square
        aria-label="Descartar sugerencias seleccionadas"
      />
      <Button
        disabled={isExecuting}
        icon="sparkles"
        onClick={reviewSuggestions}
        square
        tone="primary"
        aria-label="Buscar sugerencias"
      />
      <Button icon="settings" onClick={() => setConfigOpen(true)} square aria-label="Configurar automatizaciones" />
    </div>
  );

  return (
    <>
      <CoachFrame
        actions={actions}
        avatar={avatar}
        botSize={botSize}
        count={count}
        feedback={feedback}
        mode="suggestions"
        variant={variant}
      >
        {variant === "dashboard" ? (
          <div className="coach-suggestions-heading">
            <span>
              {count} sugerencias activas
              {visibleTodos.length ? (
                <>
                  {" · "}
                  <button type="button" onClick={() => setShowIndividualSuggestions((value) => !value)}>
                    {showIndividualSuggestions ? "ver agrupado" : "ver detallado"}
                  </button>
                </>
              ) : null}
            </span>
          </div>
        ) : null}
        <div className="coach-chat-scroll" style={{ ["--coach-visible" as string]: maxVisible }}>
          {visibleTodos.length ? (
            shouldGroupSuggestions ? (
              groupedTodos.map((group) => (
                <CoachGroupSection
                  checked={group.todos.every((todo) => selectedIds.has(todo.id))}
                  expanded={expandedGroupIds.has(group.id)}
                  key={group.id}
                  group={group}
                  interactionsByEvidenceId={interactionsByEvidenceId}
                  onGroupToggle={() => toggleGroup(group.id)}
                  onToggle={() => toggleTodos(group.todos.map((todo) => todo.id))}
                  selectedIds={selectedIds}
                  onTodoToggle={toggleTodo}
                />
              ))
            ) : (
              visibleTodos.map((todo) => (
                <CoachMessage
                  checked={selectedIds.has(todo.id)}
                  key={todo.id}
                  onToggle={() => toggleTodo(todo.id)}
                  todo={todo}
                  interactionsByEvidenceId={interactionsByEvidenceId}
                />
              ))
            )
          ) : (
            <CoachBubble as="details" className="coach-message">
              <summary>
                <span className="coach-message-text">No tengo sugerencias abiertas</span>
                <span className="coach-message-date">Hoy</span>
              </summary>
              <div className="coach-message-detail">
                No tengo comentarios pendientes para este contexto.
              </div>
            </CoachBubble>
          )}
        </div>
      </CoachFrame>
      {(configOpen || logOpen) && typeof document !== "undefined" ? createPortal(<div data-coach-overlay>
      <CoachConfigDialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        onOpenHistory={() => {
          setConfigOpen(false);
          setLogOpen(true);
        }}
        onSaved={onExecuted}
      />
      <CoachActionLogDialog open={logOpen} contactId={contactId} onClose={() => setLogOpen(false)} />
      </div>, document.body) : null}
    </>
  );
}

function CoachOnboardingContent({
  botSize = "normal",
  children,
  exitLabel = "Salir del tutorial",
  nextDisabled = false,
  nextLabel = "Siguiente",
  onBack,
  onExit,
  onNext,
  progress,
  title
}: CoachOnboardingProps) {
  return (
    <CoachFrame botSize={botSize} mode="onboarding" variant="onboarding" avatar="moka">
      <CoachBubble as="article" className="coach-onboarding-bubble">
        {progress || title ? <div className="coach-onboarding-heading">
          <span>{progress}</span>
          <h2>{title}</h2>
        </div> : null}
        <div className="coach-onboarding-content">{children}</div>
        {onNext || onBack || onExit ? <div className="coach-onboarding-actions">
          <div>{onBack ? <Button icon="arrowLeft" onClick={onBack}>Anterior</Button> : null}</div>
          <div>
            {onExit ? <Button onClick={onExit} tone="ghost">{exitLabel}</Button> : null}
            {onNext ? <Button disabled={nextDisabled} icon="arrowRight" onClick={onNext} tone="primary">{nextLabel}</Button> : null}
          </div>
        </div> : null}
      </CoachBubble>
    </CoachFrame>
  );
}

function CoachFrame({
  actions,
  avatar,
  botSize,
  children,
  count,
  feedback,
  mode,
  variant
}: {
  actions?: ReactNode;
  avatar?: "moka";
  botSize: "normal" | "mini";
  children: ReactNode;
  count?: number;
  feedback?: string;
  mode: "suggestions" | "onboarding";
  variant: "dashboard" | "contact" | "onboarding";
}) {
  const [speechCue, setSpeechCue] = useState(mode === "onboarding" ? 1 : 0);
  const speak = () => setSpeechCue(cue => cue + 1);
  return (
    <section
      aria-label="Coach IA"
      className={`coach-module ${variant} bot-${botSize} mode-${mode}`}
      {...(count === undefined ? {} : { "data-coach-count": count })}
    >
      <div className="coach-rail">
        <CoachMascot size={botSize} speaking={mode === "onboarding"} avatar={avatar} speechCue={speechCue} />
        {actions}
      </div>
      <div
        className="coach-content"
        onPointerOver={avatar === "moka" ? event => {
          if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
          const bubble = event.target.closest(".coach-bubble, .coach-group-bubble");
          if (bubble && !(event.relatedTarget instanceof Node && bubble.contains(event.relatedTarget))) speak();
        } : undefined}
        onClick={avatar === "moka" ? event => {
          if (!(event.target instanceof Element)) return;
          if (event.target.closest('.coach-group-title[aria-expanded="false"], details.coach-bubble:not([open]) > summary')) speak();
        } : undefined}
      >
        {children}
        {feedback ? <div className="coach-feedback">{feedback}</div> : null}
      </div>
    </section>
  );
}

function CoachBubble({
  as,
  children,
  className,
  flat = false
}: {
  as: "article" | "details";
  children: ReactNode;
  className: string;
  flat?: boolean;
}) {
  const classes = flat ? className : `coach-bubble ${className}`;
  if (as === "details") return <details className={classes}>{children}</details>;
  return <article className={classes}>{children}</article>;
}

type CoachTodoGroup = {
  id: string;
  todos: TodoRow[];
  todoType: string;
  currentStatus: string;
  suggestedStatus: string;
  suggestedCompany: string;
};

export function groupCoachTodos(todos: TodoRow[]): CoachTodoGroup[] {
  const groups = new Map<string, CoachTodoGroup>();
  for (const todo of todos) {
    const current = parseCoachState(todo.current_state);
    const suggested = parseCoachState(todo.suggested_state);
    const currentStatus = current.Estado_CRM ?? current.networking_status ?? "";
    const suggestedStatus = suggested.Estado_CRM ?? suggested.networking_status ?? "";
    const suggestedCompany = suggested.Empresa ?? suggested.company ?? "";
    const id = groupIdForTodo(todo.todo_type, suggestedStatus);
    const existing = groups.get(id);
    if (existing) {
      existing.todos.push(todo);
    } else {
      groups.set(id, {
        id,
        todos: [todo],
        todoType: todo.todo_type,
        currentStatus,
        suggestedStatus,
        suggestedCompany
      });
    }
  }
  return Array.from(groups.values()).sort((a, b) => {
    const byDate = todoTime(b.todos[0]) - todoTime(a.todos[0]);
    if (byDate) return byDate;
    return a.todoType.localeCompare(b.todoType, "es");
  });
}

function CoachMascot({ size, speaking = false, avatar, speechCue }: { size: "normal" | "mini"; speaking?: boolean; avatar?: "moka"; speechCue?: number }) {
  return (
    <div
      className={`coach-floating-bot coach-floating-bot-${size} ${speaking ? "speaking" : ""}`}
      aria-label="Asistente virtual del Coach IA"
    >
      <div className="coach-bot" data-coach-avatar={avatar}>
        {avatar === "moka" ? <CoachMokaAvatar speechCue={speechCue} /> : <>
        <div className="coach-bot-antenna" />
        <CoachFace />
        <div className="coach-bot-neck" />
        <div className="coach-bot-body">
          <div className="coach-bot-panel" aria-hidden="true">
            <span>C</span>
            <span>o</span>
            <span>a</span>
            <span>c</span>
            <span>h</span>
          </div>
        </div>
        </>}
      </div>
    </div>
  );
}

function CoachMessage({
  checked,
  onToggle,
  todo,
  interactionsByEvidenceId
}: {
  checked: boolean;
  onToggle: () => void;
  todo: TodoRow;
  interactionsByEvidenceId: Map<string, InteractionRow>;
}) {
  const current = parseCoachState(todo.current_state);
  const suggested = parseCoachState(todo.suggested_state);
  const evidence = parseCoachEvidence(todo.evidence);
  const currentStatus = current.Estado_CRM ?? current.networking_status ?? "";
  const suggestedStatus = suggested.Estado_CRM ?? suggested.networking_status ?? "";
  const suggestedCompany = suggested.Empresa ?? suggested.company ?? "";
  const hasStatusChange = Boolean(currentStatus || suggestedStatus);
  const isHeadhunterCompanyTodo = todo.todo_type === "HEADHUNTER_COMPANY_DETECTED" && suggestedCompany;
  const evidenceInteraction = findEvidenceInteraction(evidence, interactionsByEvidenceId);
  const summary = buildCoachSummary(todo, currentStatus, suggestedStatus);
  const detail = buildCoachDetail(todo, evidence, evidenceInteraction);
  const contactName = shortContactName(todo.summary || "contacto");
  const summaryName = compactSummaryName(todo.summary || "este contacto");

  return (
    <div className="coach-message-row">
      <CoachBubble as="details" className="coach-message">
        <summary>
          <span className="coach-message-text">
            {todo.todo_type==="CONTACT_COFFEE_DATE" ? <>Usar una cita existente para la fecha del café de <strong className="coach-contact-name">{summaryName}</strong>.</> : hasStatusChange ? (
              <>
                {summary.prefix} <strong className="coach-contact-name">{summaryName}</strong> de{" "}
                <CoachState value={currentStatus || "sin estado"} /> a{" "}
                <CoachState value={suggestedStatus || "sin estado"} />.
              </>
            ) : isHeadhunterCompanyTodo ? (
              <>
                Registra a <strong className="coach-contact-name">{summaryName}</strong> como headhunter, en{" "}
                <strong className="coach-contact-name">{suggestedCompany}</strong>.
              </>
            ) : (
              summary.prefix
            )}
          </span>
          <span className="coach-message-date">{formatCoachDate(todo.created_at)}</span>
        </summary>
        <div className="coach-message-detail">
          <div>{detail}</div>
          <div className="coach-message-actions">
            {todo.object_id ? (
              <a className="coach-contact-link" href={`/contactos?contactId=${encodeURIComponent(todo.object_id)}`}>
                Ir a {contactName}
              </a>
            ) : null}
          </div>
        </div>
      </CoachBubble>
      <input
        aria-label={`Seleccionar sugerencia de ${contactName}`}
        checked={checked}
        className="coach-message-check"
        onChange={onToggle}
        type="checkbox"
      />
    </div>
  );
}

function CoachGroupSection({
  checked,
  expanded,
  group,
  interactionsByEvidenceId,
  onGroupToggle,
  onTodoToggle,
  selectedIds,
  onToggle
}: {
  checked: boolean;
  expanded: boolean;
  group: CoachTodoGroup;
  interactionsByEvidenceId: Map<string, InteractionRow>;
  onGroupToggle: () => void;
  onTodoToggle: (todoId: string) => void;
  selectedIds: Set<string>;
  onToggle: () => void;
}) {
  const count = group.todoType==="CONTACT_COFFEE_DATE"?new Set(group.todos.map(t=>t.object_id)).size:group.todos.length;
  const noun = count === 1 ? "contacto" : "contactos";

  return (
    <div className="coach-message-row coach-group-section">
      <CoachBubble as="article" flat={expanded} className={expanded ? "coach-group-bubble" : "coach-message coach-group-bubble"}>
        <button className="coach-group-title" type="button" aria-expanded={expanded} onClick={onGroupToggle}>
          <span className="coach-message-text">
            {group.todoType==="CONTACT_COFFEE_DATE" ? <>Actualizar la fecha del café en <strong className="coach-contact-name">{count} {noun}</strong></> : group.currentStatus || group.suggestedStatus ? (
              <>
                Cambia el estado de <strong className="coach-contact-name">{count} {noun}</strong> a{" "}
                <CoachState value={group.suggestedStatus || "sin estado"} />.
              </>
            ) : group.todoType === "HEADHUNTER_COMPANY_DETECTED" ? (
              <>
                Registra <strong className="coach-contact-name">{count} {noun}</strong> como headhunters.
              </>
            ) : (
              <>
                Revisa <strong className="coach-contact-name">{count} {noun}</strong> con sugerencias vigentes.
              </>
            )}
          </span>
          <span className="coach-group-marker" aria-hidden="true">{expanded ? "−" : "+"}</span>
        </button>
        {expanded ? (
          <div className="coach-group-messages">
            {group.todos.map((todo) => (
              <CoachMessage
                checked={selectedIds.has(todo.id)}
                key={todo.id}
                onToggle={() => onTodoToggle(todo.id)}
                todo={todo}
                interactionsByEvidenceId={interactionsByEvidenceId}
              />
            ))}
          </div>
        ) : null}
      </CoachBubble>
      {!expanded ? (
        <input
          aria-label={`Seleccionar ${count} sugerencias agrupadas`}
          checked={checked}
          className="coach-message-check"
          onChange={onToggle}
          type="checkbox"
        />
      ) : null}
    </div>
  );
}

function CoachState({ value }: { value: string }) {
  return <span className={`coach-state ${statusClass(value)}`}>{value}</span>;
}

function groupIdForTodo(todoType: string, suggestedStatus: string) {
  if (todoType === "NETWORKING_STATUS_CHANGE") return `${todoType}|${suggestedStatus}`;
  if (todoType === "HEADHUNTER_COMPANY_DETECTED") return todoType;
  return todoType;
}

function sortTodosByDate(todos: TodoRow[]) {
  return [...todos].sort((a, b) => todoTime(b) - todoTime(a));
}

function todoTime(todo: Pick<TodoRow, "created_at">) {
  const time = new Date(todo.created_at).getTime();
  return Number.isNaN(time) ? 0 : time;
}
