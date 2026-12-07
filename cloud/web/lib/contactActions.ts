import { sharedCalendarBuild } from "./sharedCalendarEnvironment";
import { supabase } from "./supabaseClient";
import { notifyNetworkingDataChanged } from "./networkingDataRevision";
import { cleanContactCompany, cleanContactRole } from "./format";
import { triggerCoachRuleReviewForContacts } from "./coachRuleTriggers";
import { setContactObjectiveAssignments } from "./cycleObjectiveActions";
import { networkingWriteContext } from "./networkingCycles";
import type { ContactRow } from "./readModel";
import { measureOperation } from "./operationDiagnostics";
import { INVALID_PHONE_MESSAGE, isValidPhone } from "./phoneValidation";
import { normalizeEmail } from "./emailValidation";
export { isValidEmail, normalizeEmail } from "./emailValidation";
export { isValidPhone } from "./phoneValidation";

export const NETWORKING_STATUSES = [
  "Pendiente",
  "Contactado",
  "Agendado",
  "Cita concretada",
  "Agradecimiento enviado"
] as const;

const OFFICIAL_NETWORKING_STATUSES = new Set<string>(NETWORKING_STATUSES);

export type ContactEditorInput = {
  contactId?: string;
  displayName: string;
  company: string;
  role: string;
  networkingStatus: string;
  networkingFocus: boolean;
  isHeadhunter: boolean;
  headhunterDomains: string[];
  emails: string[];
  originalEmails?: string[];
  phones: string[];
  objectiveIds?: string[];
  source?: string;
};

export type ContactFlagsInput = {
  networkingFocus?: boolean;
  isHeadhunter?: boolean;
  source?: string;
  reviewCoach?: boolean;
};

export type DeactivateContactsResult = {
  contactIds: string[];
  count: number;
  closedTodoCount: number;
};

export async function updateContactNetworkingStatus(
  contactId: string,
  nextStatus: string,
  source = "contact_profile",
  options: { reviewCoach?: boolean; expectedOwner?: string; expectedContext?: string; invalidate?: boolean } = {}
) {
  if (!supabase) throw new Error("Supabase no esta configurado.");
  if (!OFFICIAL_NETWORKING_STATUSES.has(nextStatus)) throw new Error("Estado networking no valido.");

  const { data: authData, error: authError } = await measureOperation("contact-auth", () => supabase!.auth.getUser());
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");
  if (options.expectedOwner && options.expectedOwner !== userId) throw new Error("board_access_changed");

  const { data: contact, error: contactError } = await measureOperation("contact-previous", () => supabase!
    .from("contacts")
    .select("id,networking_status")
    .eq("id", contactId)
    .eq("user_id", userId)
    .maybeSingle());
  if (contactError) throw contactError;
  if (!contact) throw new Error("No encontre el contacto.");
  if (contact.networking_status === nextStatus) return { status: nextStatus, previousStatus: contact.networking_status };

  const writeContext = await measureOperation("contact-context", networkingWriteContext);
  if (options.expectedContext && options.expectedContext !== writeContext) throw new Error("board_context_changed");
  const now = new Date().toISOString();
  const { data: invocation, error: invocationError } = await measureOperation("contact-invocation", () => supabase!
    .from("action_invocations")
    .insert({
      user_id: userId,
      action_name: "contact.update_networking_status",
      actor_type: "user",
      status: "confirmed",
      object_type: "contact",
      object_id: contactId,
      input_json: {
        current_status: contact.networking_status,
        suggested_status: nextStatus,
        source
      },
      requires_confirmation: false,
      confirmed_at: now
    })
    .select("id")
    .single());
  if (invocationError) throw invocationError;

  try {
    const { data: persisted, error: updateError } = await measureOperation("contact-write", () => supabase!
      .from("contacts")
      .update({ networking_status: nextStatus, networking_write_context: writeContext })
      .eq("id", contactId)
      .eq("user_id", userId).select("networking_status").single());
    if (updateError) throw updateError;
    if (persisted?.networking_status !== nextStatus) throw new Error("contact_write_unconfirmed");

    const { error: auditError } = await measureOperation("contact-audit", () => supabase!.from("audit_log").insert({
      user_id: userId,
      actor: "user",
      action: "contact.update_networking_status",
      object_type: "contact",
      object_id: contactId,
      before_json: { networking_status: contact.networking_status },
      after_json: { networking_status: nextStatus }
    }));
    if (auditError) throw auditError;

    const { error: invocationDoneError } = await measureOperation("contact-completion", () => supabase!
      .from("action_invocations")
      .update({
        status: "executed",
        output_json: { contact_id: contactId, networking_status: nextStatus },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId));
    if (invocationDoneError) throw invocationDoneError;
    if (options.reviewCoach !== false) {
      await triggerCoachRuleReviewForContacts([contactId], "contact.update_networking_status");
    }
  } catch (error) {
    await supabase
      .from("action_invocations")
      .update({
        status: "failed",
        error_message: error instanceof Error ? error.message : "Error al actualizar estado networking."
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    throw error;
  } finally {
    // A partial or uncertain write also makes cached reads unsafe.
    if (options.invalidate !== false) notifyNetworkingDataChanged();
  }

  return { status: nextStatus, previousStatus: contact.networking_status };
}

export async function updateContactFlags(contactId: string, flags: ContactFlagsInput) {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const patch: Record<string, boolean> = {};
  if (typeof flags.networkingFocus === "boolean") patch.networking_focus = flags.networkingFocus;
  if (typeof flags.isHeadhunter === "boolean") patch.is_headhunter = flags.isHeadhunter;
  if (!Object.keys(patch).length) return { updated: false };

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");

  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id,networking_focus,is_headhunter")
    .eq("id", contactId)
    .eq("user_id", userId)
    .maybeSingle();
  if (contactError) throw contactError;
  if (!contact) throw new Error("No encontre el contacto.");

  const before = {
    networking_focus: contact.networking_focus,
    is_headhunter: contact.is_headhunter
  };
  const effectivePatch: Record<string, boolean> = {};
  if ("networking_focus" in patch && before.networking_focus !== patch.networking_focus) {
    effectivePatch.networking_focus = patch.networking_focus;
  }
  if ("is_headhunter" in patch && before.is_headhunter !== patch.is_headhunter) {
    effectivePatch.is_headhunter = patch.is_headhunter;
  }
  if (!Object.keys(effectivePatch).length) return { updated: false };

  const now = new Date().toISOString();
  const { data: invocation, error: invocationError } = await supabase
    .from("action_invocations")
    .insert({
      user_id: userId,
      action_name: "contact.update_flags",
      actor_type: "user",
      status: "confirmed",
      object_type: "contact",
      object_id: contactId,
      input_json: {
        before,
        patch: effectivePatch,
        source: flags.source || "contact_profile"
      },
      requires_confirmation: false,
      confirmed_at: now
    })
    .select("id")
    .single();
  if (invocationError) throw invocationError;

  try {
    const { error: updateError } = await supabase
      .from("contacts")
      .update({ ...effectivePatch, networking_write_context: await networkingWriteContext() })
      .eq("id", contactId)
      .eq("user_id", userId);
    if (updateError) throw updateError;
    notifyNetworkingDataChanged();

    await supabase.from("audit_log").insert({
      user_id: userId,
      actor: "user",
      action: "contact.update_flags",
      object_type: "contact",
      object_id: contactId,
      before_json: before,
      after_json: { ...before, ...effectivePatch }
    });

    const { error: invocationDoneError } = await supabase
      .from("action_invocations")
      .update({
        status: "executed",
        output_json: { contact_id: contactId, ...effectivePatch },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    if (invocationDoneError) throw invocationDoneError;
    if (flags.reviewCoach !== false) {
      await triggerCoachRuleReviewForContacts([contactId], "contact.update_flags");
    }
  } catch (error) {
    await supabase
      .from("action_invocations")
      .update({
        status: "failed",
        error_message: error instanceof Error ? error.message : "Error al actualizar marcas del contacto."
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    throw error;
  } finally {
    notifyNetworkingDataChanged();
  }

  return { updated: true };
}

export async function deactivateContacts(
  contactIds: string[],
  source: "contact_profile" | "contacts_bulk"
): Promise<DeactivateContactsResult> {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const requestedIds = uniqueClean(contactIds);
  if (!requestedIds.length) throw new Error("Selecciona al menos un contacto.");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");

  const { data: contacts, error: contactsError } = await supabase
    .from("contacts")
    .select("id,display_name,is_active")
    .eq("user_id", userId)
    .in("id", requestedIds);
  if (contactsError) throw contactsError;
  if ((contacts ?? []).length !== requestedIds.length) {
    throw new Error("No pude validar todos los contactos seleccionados.");
  }

  const activeContacts = (contacts ?? []).filter((contact) => contact.is_active);
  const activeIds = activeContacts.map((contact) => contact.id);
  if (!activeIds.length) return { contactIds: [], count: 0, closedTodoCount: 0 };

  const now = new Date().toISOString();
  const { data: invocation, error: invocationError } = await supabase
    .from("action_invocations")
    .insert({
      user_id: userId,
      action_name: "contact.deactivate",
      actor_type: "user",
      status: "confirmed",
      object_type: "contact",
      object_id: activeIds.length === 1 ? activeIds[0] : null,
      input_json: { contact_ids: activeIds, source },
      requires_confirmation: true,
      confirmed_at: now
    })
    .select("id")
    .single();
  if (invocationError) throw invocationError;

  try {
    const { data: updatedContacts, error: updateError } = await supabase
      .from("contacts")
      .update({ is_active: false })
      .eq("user_id", userId)
      .eq("is_active", true)
      .in("id", activeIds)
      .select("id");
    if (updateError) throw updateError;

    const updatedIds = (updatedContacts ?? []).map((contact) => contact.id);
    if (updatedIds.length !== activeIds.length) {
      throw new Error("No pude desactivar todos los contactos seleccionados.");
    }

    const { data: closedTodos, error: todosError } = await supabase
      .from("todos")
      .update({
        status: "auto_resolved",
        resolved_at: now,
        reason: "El contacto fue retirado de la red activa."
      })
      .eq("user_id", userId)
      .eq("object_type", "contact")
      .eq("status", "active")
      .in("object_id", updatedIds)
      .select("id");
    if (todosError) throw todosError;

    const { error: auditError } = await supabase.from("audit_log").insert(
      activeContacts.map((contact) => ({
        user_id: userId,
        actor: "user",
        action: "contact.deactivate",
        object_type: "contact",
        object_id: contact.id,
        before_json: { display_name: contact.display_name, is_active: true },
        after_json: { display_name: contact.display_name, is_active: false }
      }))
    );
    if (auditError) throw auditError;

    const { error: invocationDoneError } = await supabase
      .from("action_invocations")
      .update({
        status: "executed",
        output_json: {
          contact_ids: updatedIds,
          count: updatedIds.length,
          closed_todo_count: closedTodos?.length ?? 0
        },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    if (invocationDoneError) throw invocationDoneError;

    return {
      contactIds: updatedIds,
      count: updatedIds.length,
      closedTodoCount: closedTodos?.length ?? 0
    };
  } catch (error) {
    await supabase
      .from("action_invocations")
      .update({
        status: "failed",
        error_message: error instanceof Error ? error.message : "Error al eliminar contactos."
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    throw error;
  } finally {
    notifyNetworkingDataChanged();
  }
}

export async function saveContactFromEditor(input: ContactEditorInput) {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const normalized = normalizeContactEditorInput(input);
  if (!normalized.displayName) throw new Error("El nombre del contacto es obligatorio.");
  if (!OFFICIAL_NETWORKING_STATUSES.has(normalized.networkingStatus)) throw new Error("Estado networking no valido.");
  if (normalized.phones.some((phone) => !isValidPhone(phone))) {
    throw new Error(INVALID_PHONE_MESSAGE);
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = authData.user?.id;
  if (!userId) throw new Error("No hay usuario autenticado.");

  const isCreate = !normalized.contactId;
  const now = new Date().toISOString();
  const actionName = isCreate ? "contact.create" : "contact.update";
  const before = isCreate ? null : await readContactSnapshot(userId, normalized.contactId);

  const { data: invocation, error: invocationError } = await supabase
    .from("action_invocations")
    .insert({
      user_id: userId,
      action_name: actionName,
      actor_type: "user",
      status: "confirmed",
      object_type: "contact",
      object_id: normalized.contactId || null,
      input_json: {
        ...normalized,
        source: normalized.source || "contact_editor"
      },
      requires_confirmation: false,
      confirmed_at: now
    })
    .select("id")
    .single();
  if (invocationError) throw invocationError;

  try {
    let contactId = normalized.contactId;
    const contactPayload = {
      display_name: normalized.displayName,
      company: normalized.company,
      role: normalized.role,
      networking_status: normalized.networkingStatus,
      networking_focus: normalized.networkingFocus,
      networking_write_context: await networkingWriteContext(),
      is_headhunter: normalized.isHeadhunter,
      headhunter_domains: normalized.headhunterDomains
    };

    if (isCreate) {
      const { data: created, error: createError } = await supabase
        .from("contacts")
        .insert({
          user_id: userId,
          ...contactPayload
        })
        .select("id")
        .single();
      if (createError) throw createError;
      contactId = created.id;
    } else {
      const { error: updateError } = await supabase
        .from("contacts")
        .update(contactPayload)
        .eq("id", contactId)
        .eq("user_id", userId);
      if (updateError) throw updateError;
    }

    if (!contactId) throw new Error("No pude determinar el ID del contacto.");
    if (process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED==="1" && sharedCalendarBuild() && (input.originalEmails || isCreate)) {
      await updateVisibleEmails(userId, contactId, input.originalEmails??[], normalized.emails);
    } else {
      await replaceContactEmails(userId, contactId, normalized.emails);
    }
    await replaceContactPhones(userId, contactId, normalized.phones);
    if (normalized.objectiveIds !== undefined) {
      await setContactObjectiveAssignments({
        contactId,
        objectiveIds: normalized.objectiveIds,
        source: "user"
      });
    }

    const after = await readContactSnapshot(userId, contactId);
    await supabase.from("audit_log").insert({
      user_id: userId,
      actor: "user",
      action: actionName,
      object_type: "contact",
      object_id: contactId,
      before_json: before,
      after_json: after
    });

    const { error: invocationDoneError } = await supabase
      .from("action_invocations")
      .update({
        status: "executed",
        object_id: contactId,
        output_json: { contact_id: contactId },
        executed_at: now
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    if (invocationDoneError) throw invocationDoneError;

    await triggerCoachRuleReviewForContacts([contactId], actionName);
    return { contactId };
  } catch (error) {
    await supabase
      .from("action_invocations")
      .update({
        status: "failed",
        error_message: error instanceof Error ? error.message : "Error al guardar contacto."
      })
      .eq("id", invocation.id)
      .eq("user_id", userId);
    throw error;
  } finally {
    notifyNetworkingDataChanged();
  }
}

function normalizeContactEditorInput(input: ContactEditorInput) {
  return {
    contactId: input.contactId || undefined,
    displayName: input.displayName.trim(),
    company: cleanContactCompany(input.company),
    role: cleanContactRole(input.role),
    networkingStatus: input.networkingStatus,
    networkingFocus: input.networkingFocus,
    isHeadhunter: input.isHeadhunter,
    headhunterDomains: uniqueClean(input.headhunterDomains.map(normalizeDomain).filter(Boolean)),
    emails: uniqueClean(input.emails.map(normalizeEmail).filter(Boolean)),
    phones: uniqueClean(input.phones.map((phone) => phone.trim()).filter(Boolean)),
    objectiveIds: input.objectiveIds === undefined ? undefined : uniqueClean(input.objectiveIds),
    source: input.source
  };
}

async function readContactSnapshot(userId: string, contactId: string | undefined): Promise<Record<string, unknown> | null> {
  if (!contactId || !supabase) return null;
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id,display_name,company,role,networking_status,networking_focus,is_headhunter,headhunter_domains,is_active,updated_at")
    .eq("id", contactId)
    .eq("user_id", userId)
    .maybeSingle();
  if (contactError) throw contactError;
  if (!contact) throw new Error("No encontre el contacto.");

  const [{ data: emails, error: emailsError }, { data: phones, error: phonesError }] = await Promise.all([
    supabase
      .from("contact_emails")
      .select("email,normalized_email,domain,is_primary")
      .eq("contact_id", contactId)
      .eq("user_id", userId)
      .order("is_primary", { ascending: false }),
    supabase
      .from("contact_phones")
      .select("phone,normalized_phone,normalized_phone_last8,is_primary")
      .eq("contact_id", contactId)
      .eq("user_id", userId)
      .order("is_primary", { ascending: false })
  ]);
  if (emailsError) throw emailsError;
  if (phonesError) throw phonesError;

  return { contact, emails: emails ?? [], phones: phones ?? [] };
}

// Only remove addresses that the editor actually displayed. Calendar enrichment is append-only.
async function updateVisibleEmails(userId:string,contactId:string,original:string[],emails:string[]){
  if(!supabase)throw Error("Supabase no esta configurado.");
  const {error}=await supabase.rpc("contact_email_delta_v1",{p_contact:contactId,p_before:uniqueClean(original.map(normalizeEmail).filter(Boolean)),p_after:emails});
  if(error?.code==="PGRST202"){
    // Before the DEV migration is installed, scope the legacy writer to the form's original snapshot.
    await replaceContactEmails(userId,contactId,emails,original);return;
  }
  if(error)throw error;
}
async function replaceContactEmails(userId: string, contactId: string, emails: string[], visible?:string[]) {
  if (!supabase) throw new Error("Supabase no esta configurado.");
  if(!visible || visible.length){
    const deletion=supabase.from("contact_emails").delete().eq("user_id",userId).eq("contact_id",contactId);
    const {error}=await (visible ? deletion.in("normalized_email",visible.map(normalizeEmail)) : deletion);
    if(error)throw error;
  }
  if (!emails.length) return;

  const { error: insertError } = await supabase.from("contact_emails").insert(
    emails.map((email, index) => ({
      user_id: userId,
      contact_id: contactId,
      email,
      normalized_email: normalizeEmail(email),
      domain: domainFromEmail(email),
      is_primary: index === 0,
      source: "app"
    }))
  );
  if (insertError) throw insertError;
}

async function replaceContactPhones(userId: string, contactId: string, phones: string[]) {
  if (!supabase) throw new Error("Supabase no esta configurado.");
  const { error: deleteError } = await supabase
    .from("contact_phones")
    .delete()
    .eq("user_id", userId)
    .eq("contact_id", contactId);
  if (deleteError) throw deleteError;
  if (!phones.length) return;

  const { error: insertError } = await supabase.from("contact_phones").insert(
    phones.map((phone, index) => {
      const normalized = normalizePhone(phone);
      return {
        user_id: userId,
        contact_id: contactId,
        phone,
        normalized_phone: normalized,
        normalized_phone_last8: normalized.slice(-8) || null,
        is_primary: index === 0,
        source: "app"
      };
    })
  );
  if (insertError) throw insertError;
}

function uniqueClean(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

export function normalizePhone(phone: string) {
  return phone.replace(/[^\d+]/g, "");
}

function domainFromEmail(email: string) {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  if (at < 0) return null;
  const domain = normalized.slice(at);
  return domain.length > 1 ? domain : null;
}

function normalizeDomain(domain: string) {
  const clean = domain.trim().toLowerCase();
  if (!clean) return "";
  return clean.startsWith("@") ? clean : `@${clean}`;
}

export function contactToEditorInput(contact: ContactRow): ContactEditorInput {
  return {
    contactId: contact.id,
    displayName: contact.display_name || "",
    company: cleanContactCompany(contact.company),
    role: cleanContactRole(contact.role),
    networkingStatus: contact.networking_status || "Pendiente",
    networkingFocus: Boolean(contact.networking_focus),
    isHeadhunter: Boolean(contact.is_headhunter),
    headhunterDomains: contact.headhunter_domains ?? [],
    originalEmails: (contact.contact_emails ?? []).map((item) => item.email),
    emails: (contact.contact_emails ?? []).map((item) => item.email),
    phones: (contact.contact_phones ?? []).map((item) => item.phone),
    objectiveIds: (contact.contact_objective_assignments ?? [])
      .map((assignment) => assignment.objective_id)
      .filter(Boolean),
    source: "contact_profile"
  };
}
