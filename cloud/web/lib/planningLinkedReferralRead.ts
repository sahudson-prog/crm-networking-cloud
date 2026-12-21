import { readCompletePages } from "./completeRead";
import { readSharedView } from "./indicatorReads";
import type { LinkedPlanningReferral } from "./planningFutureCoffee";
import { supabase } from "./supabaseClient";

type LinkedRow = { id: string; linked_contact_id: string; referred_by_contact_id: string; created_at: string };

/** Only the relation, without the notes or channel data of the original referral. */
export async function readLinkedPlanningReferrals(): Promise<LinkedPlanningReferral[]> {
  return readSharedView("planning-linked-referral-evidence", async () => {
    if (!supabase) throw new Error("planning_not_configured");
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new Error("planning_access_denied");
    const owner = data.user.id;
    const rows = await readCompletePages<LinkedRow>(async (from, to) => await supabase!
      .from("referrals").select("id,linked_contact_id,referred_by_contact_id,created_at", { count: "exact" })
      .eq("user_id", owner).eq("status", "active").not("linked_contact_id", "is", null)
      .order("id").range(from, to).returns<LinkedRow[]>());
    if (rows.some(row => !row.linked_contact_id || !row.referred_by_contact_id)) throw new Error("planning_linked_referrals_incomplete");
    return rows.map(row => ({ id: row.id, linkedContactId: row.linked_contact_id, referredByContactId: row.referred_by_contact_id, createdAt: row.created_at }));
  });
}
