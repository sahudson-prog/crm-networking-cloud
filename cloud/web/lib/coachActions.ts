import { COFFEE_TODO_TYPE, executeCoffeeDateTodo } from "./coffeeCoach.ts";
import { supabase } from "./supabaseClient.ts";
import { notifyNetworkingDataChanged } from "./networkingDataRevision.ts";
import { networkingWriteContext } from "./networkingCycles.ts";
import { normalizeHeadhunterCompanyName } from "./headhunterCompanyMaster.ts";
import type { TodoRow } from "./readModel.ts";

type ParsedState = {
  Estado_CRM?: string;
  networking_status?: string;
  Empresa?: string;
  company?: string;
};

export type CoachExecutionResult = {
  executed: number;
  unsupported: number;
  errors: string[];
};

export type CoachDismissResult = {
  dismissed: number;
  errors: string[];
};

const OFFICIAL_STATUSES = new Set([
  "Pendiente",
  "Contactado",
  "Agendado",
  "Cita concretada",
  "Agradecimiento enviado"
]);

export async function executeCoachTodos(todos: TodoRow[]): Promise<CoachExecutionResult> {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");

  let executed = 0;
  let unsupported = 0;
  const errors: string[] = [];

  for (const todo of todos) {
    try {
      const result = await executeCoachTodo({
        todo,
        userId,
        actorType: "user",
        requiresConfirmation: true
      });
      if (result === "unsupported") {
        unsupported += 1;
        continue;
      }
      executed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error al ejecutar una sugerencia.";
      errors.push(message);
    }
  }

  return { executed, unsupported, errors };
}

export async function executeCoachTodo({
  todo,
  userId,
  actorType,
  requiresConfirmation
}: {
  todo: TodoRow;
  userId: string;
  actorType: "user" | "rule" | "ai" | "system";
  requiresConfirmation: boolean;
}): Promise<"executed" | "unsupported"> {
  if (todo.todo_type === COFFEE_TODO_TYPE) return executeCoffeeDateTodo(todo,userId);
  if (todo.todo_type === "NETWORKING_STATUS_CHANGE") {
    return executeNetworkingStatusTodo({ todo, userId, actorType, requiresConfirmation });
  }
  if (todo.todo_type === "HEADHUNTER_COMPANY_DETECTED") {
    return executeContactCompanyTodo({ todo, userId, actorType, requiresConfirmation });
  }
  return "unsupported";
}

export async function executeNetworkingStatusTodo({
  todo,
  userId,
  actorType,
  requiresConfirmation
}: {
  todo: TodoRow;
  userId: string;
  actorType: "user" | "rule" | "ai" | "system";
  requiresConfirmation: boolean;
}): Promise<"executed" | "unsupported"> {
  if (!supabase) throw new Error("Supabase no esta configurado.");
  if (todo.todo_type !== "NETWORKING_STATUS_CHANGE") return "unsupported";

  const contactId = todo.object_id;
  const suggestedStatus = suggestedNetworkingStatus(todo);
  if (!contactId || !suggestedStatus || !OFFICIAL_STATUSES.has(suggestedStatus)) return "unsupported";

  let invocationId: string | null = null;

  try {
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("id,networking_status")
      .eq("id", contactId)
      .eq("user_id", userId)
      .maybeSingle();
    if (contactError) throw contactError;
    if (!contact) throw new Error(`No encontre el contacto asociado a la sugerencia ${todo.id}.`);

    const now = new Date().toISOString();
    const invocationInput = {
      todo_id: todo.id,
      current_status: contact.networking_status,
      suggested_status: suggestedStatus
    };

    const { data: invocation, error: invocationError } = await supabase
      .from("action_invocations")
      .insert({
        user_id: userId,
        action_name: "contact.update_networking_status",
        actor_type: actorType,
        status: requiresConfirmation ? "confirmed" : "requested",
        source_todo_id: todo.id,
        object_type: "contact",
        object_id: contactId,
        input_json: invocationInput,
        requires_confirmation: requiresConfirmation,
        confirmed_at: requiresConfirmation ? now : null
      })
      .select("id")
      .single();
    if (invocationError) throw invocationError;
    invocationId = invocation.id;

    const { error: updateContactError } = await supabase
      .from("contacts")
      .update({ networking_status: suggestedStatus, networking_write_context: await networkingWriteContext() })
      .eq("id", contactId)
      .eq("user_id", userId);
    if (updateContactError) throw updateContactError;
    notifyNetworkingDataChanged();

    const { error: updateTodoError } = await supabase
      .from("todos")
      .update({ status: "done", resolved_at: now })
      .eq("id", todo.id)
      .eq("user_id", userId);
    if (updateTodoError) throw updateTodoError;

    await supabase.from("audit_log").insert({
      user_id: userId,
      actor: actorType,
      action: "contact.update_networking_status",
      object_type: "contact",
      object_id: contactId,
      before_json: { networking_status: contact.networking_status },
      after_json: { networking_status: suggestedStatus }
    });

    const { error: invocationDoneError } = await supabase
      .from("action_invocations")
      .update({
        status: "executed",
        output_json: { contact_id: contactId, networking_status: suggestedStatus },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    if (invocationDoneError) throw invocationDoneError;

    return "executed";
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al ejecutar una sugerencia.";
    if (invocationId) {
      await supabase
        .from("action_invocations")
        .update({ status: "failed", error_message: message })
        .eq("id", invocationId)
        .eq("user_id", userId);
    }
    throw error;
  }
}

async function executeContactCompanyTodo({
  todo,
  userId,
  actorType,
  requiresConfirmation
}: {
  todo: TodoRow;
  userId: string;
  actorType: "user" | "rule" | "ai" | "system";
  requiresConfirmation: boolean;
}): Promise<"executed" | "unsupported"> {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const contactId = todo.object_id;
  const suggestedCompany = suggestedContactCompany(todo);
  if (!contactId || !suggestedCompany) return "unsupported";

  let invocationId: string | null = null;

  try {
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("id,company")
      .eq("id", contactId)
      .eq("user_id", userId)
      .maybeSingle();
    if (contactError) throw contactError;
    if (!contact) throw new Error(`No encontre el contacto asociado a la sugerencia ${todo.id}.`);

    const currentCompany = (contact.company ?? "").trim();
    if (
      currentCompany &&
      normalizeHeadhunterCompanyName(currentCompany) !== normalizeHeadhunterCompanyName(suggestedCompany)
    ) {
      return "unsupported";
    }

    const now = new Date().toISOString();
    const invocationInput = {
      todo_id: todo.id,
      current_company: currentCompany,
      suggested_company: suggestedCompany
    };

    const { data: invocation, error: invocationError } = await supabase
      .from("action_invocations")
      .insert({
        user_id: userId,
        action_name: "contact.update_company",
        actor_type: actorType,
        status: requiresConfirmation ? "confirmed" : "requested",
        source_todo_id: todo.id,
        object_type: "contact",
        object_id: contactId,
        input_json: invocationInput,
        requires_confirmation: requiresConfirmation,
        confirmed_at: requiresConfirmation ? now : null
      })
      .select("id")
      .single();
    if (invocationError) throw invocationError;
    invocationId = invocation.id;

    if (!currentCompany) {
      const { error: updateContactError } = await supabase
        .from("contacts")
        .update({ company: suggestedCompany })
        .eq("id", contactId)
        .eq("user_id", userId);
      if (updateContactError) throw updateContactError;
    }

    const { error: updateTodoError } = await supabase
      .from("todos")
      .update({ status: "done", resolved_at: now })
      .eq("id", todo.id)
      .eq("user_id", userId);
    if (updateTodoError) throw updateTodoError;

    await supabase.from("audit_log").insert({
      user_id: userId,
      actor: actorType,
      action: "contact.update_company",
      object_type: "contact",
      object_id: contactId,
      before_json: { company: currentCompany },
      after_json: { company: suggestedCompany }
    });

    const { error: invocationDoneError } = await supabase
      .from("action_invocations")
      .update({
        status: "executed",
        output_json: { contact_id: contactId, company: suggestedCompany },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    if (invocationDoneError) throw invocationDoneError;

    return "executed";
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al ejecutar una sugerencia.";
    if (invocationId) {
      await supabase
        .from("action_invocations")
        .update({ status: "failed", error_message: message })
        .eq("id", invocationId)
        .eq("user_id", userId);
    }
    throw error;
  }
}

export async function dismissCoachTodos(todos: TodoRow[]): Promise<CoachDismissResult> {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");

  let dismissed = 0;
  const errors: string[] = [];
  const now = new Date().toISOString();

  for (const todo of todos) {
    let invocationId: string | null = null;
    try {
      const { data: invocation, error: invocationError } = await supabase
        .from("action_invocations")
        .insert({
          user_id: userId,
          action_name: "todo.dismiss",
          actor_type: "user",
          status: "confirmed",
          source_todo_id: todo.id,
          object_type: todo.object_type,
          object_id: todo.object_id,
          input_json: { todo_id: todo.id, todo_type: todo.todo_type },
          requires_confirmation: true,
          confirmed_at: now
        })
        .select("id")
        .single();
      if (invocationError) throw invocationError;
      invocationId = invocation.id;

      const { error: updateTodoError } = await supabase
        .from("todos")
        .update({ status: "dismissed", resolved_at: now })
        .eq("id", todo.id)
        .eq("user_id", userId);
      if (updateTodoError) throw updateTodoError;

      await supabase.from("audit_log").insert({
        user_id: userId,
        actor: "user",
        action: "todo.dismiss",
        object_type: "todo",
        object_id: todo.id,
        before_json: { status: todo.status },
        after_json: { status: "dismissed" }
      });

      const { error: invocationDoneError } = await supabase
        .from("action_invocations")
        .update({
          status: "executed",
          output_json: { todo_id: todo.id, status: "dismissed" },
          executed_at: now
        })
        .eq("id", invocation.id)
        .eq("user_id", userId);
      if (invocationDoneError) throw invocationDoneError;

      dismissed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error al descartar una sugerencia.";
      if (invocationId) {
        await supabase
          .from("action_invocations")
          .update({ status: "failed", error_message: message })
          .eq("id", invocationId)
          .eq("user_id", userId);
      }
      errors.push(message);
    }
  }

  return { dismissed, errors };
}

function suggestedNetworkingStatus(todo: TodoRow) {
  const suggested = parseState(todo.suggested_state);
  return suggested.Estado_CRM ?? suggested.networking_status ?? "";
}

function suggestedContactCompany(todo: TodoRow) {
  const suggested = parseState(todo.suggested_state);
  return (suggested.Empresa ?? suggested.company ?? "").trim();
}

function parseState(value: string | null | undefined): ParsedState {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
