import { readCompletePages } from "./completeRead";
import { readSharedView } from "./indicatorReads";
import type { PlanningReferral } from "./planningRecommendations";
import { supabase } from "./supabaseClient";

type Row = {
  id: string; created_at: string; updated_at: string; referred_by_contact_id: string; referred_name: string | null;
  referred_company: string | null; referred_role: string | null; referred_email: string | null;
  referred_phone: string | null; notes: string | null; status: string;
};
const columns = "id,created_at,updated_at,referred_by_contact_id,referred_name,referred_company,referred_role,referred_email,referred_phone,notes,status";
function mapReferral(row: Row): PlanningReferral {
  return {
    id: row.id, createdAt: row.created_at, updatedAt: row.updated_at, referredByContactId: row.referred_by_contact_id,
    referredName: row.referred_name ?? "", referredCompany: row.referred_company ?? "", referredRole: row.referred_role ?? "",
    referredEmail: row.referred_email ?? "", referredPhone: row.referred_phone ?? "", notes: row.notes ?? "", status: row.status,
    linkedContactId: null, linkedContactActive: false, linkedContactName: "", linkedContactStatus: ""
  };
}

export async function readPlanningReferrals(cycleStartedAt: string | null) {
  if (!cycleStartedAt) return [];
  const cycleStart = Date.parse(cycleStartedAt);
  if (!Number.isFinite(cycleStart)) throw new Error("planning_cycle_date_invalid");
  const since = new Date(cycleStart).toISOString();
  return readSharedView("planning-referrals-since:" + since, async () => {
    if (!supabase) throw new Error("planning_not_configured");
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new Error("planning_access_denied");
    const owner = data.user.id;
    const rows = await readCompletePages<Row>(async (from, to) => await supabase!
      .from("referrals").select(columns, { count: "exact" }).eq("user_id", owner).eq("status", "active")
      .is("linked_contact_id", null).gte("created_at", since).order("id").range(from, to).returns<Row[]>());
    return rows.map(mapReferral);
  });
}

export async function readPlanningReferral(id: string, referrerId: string) {
  if (!supabase) throw new Error("planning_not_configured");
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("planning_access_denied");
  const result = await supabase.from("referrals").select(columns).eq("id", id).eq("user_id", data.user.id)
    .eq("referred_by_contact_id", referrerId).eq("status", "active").is("linked_contact_id", null).maybeSingle<Row>();
  if (result.error) throw result.error;
  return result.data ? mapReferral(result.data) : null;
}
