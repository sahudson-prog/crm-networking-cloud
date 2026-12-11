import { readCompletePages } from "./completeRead";
import { activeInteractions, CALENDAR_VISIBILITY_JOIN, withoutCancelledCalendar } from "./interactionState";
import { sharedCalendarBuild } from "./sharedCalendarEnvironment";
import { supabase } from "./supabaseClient";
import { buildRecentCards, recentWindow, type RecentInteraction } from "./recentContacts";
import { readContactById, readContactHistory } from "./cloudData";

export async function readRecentContactCards() {
  const client = supabase;
  if (!client) throw new Error("No se pudo conectar.");
  const range = recentWindow();
  const rows = await readCompletePages<RecentInteraction & { metadata: Record<string, unknown> | null }>(async (from, to) => {
    let q = withoutCancelledCalendar(client.from("interactions")
      .select("id,occurred_at,interaction_type,direction,metadata," + CALENDAR_VISIBILITY_JOIN +
        ",contact_participants:interaction_participants!inner(contact:contacts!inner(id,display_name,networking_status,is_active))", { count: "exact" }))
      .eq("contact_participants.contact.is_active", true)
      .gte("occurred_at", range.from).lt("occurred_at", range.to);
    if (process.env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE === "1" && sharedCalendarBuild()) {
      q = q.eq("contact_participants.calendar_history_participant_visible_v1", true);
    }
    const result = await q.order("occurred_at", { ascending: false }).order("id").range(from, to);
    return { ...result, data: result.data as unknown as (RecentInteraction & { metadata: Record<string, unknown> | null })[] | null };
  });
  return buildRecentCards(activeInteractions(rows), range);
}

export async function readRecentContactHistory(id: string) {
  const contact = await readContactById(id);
  if (!contact) throw new Error("Este contacto ya no está disponible.");
  const { interactions, interactionParticipants, externalInteractionSources } = await readContactHistory(id);
  return { contact, interactions, participants: interactionParticipants, sources: externalInteractionSources };
}
