import { NETWORKING_STATUSES } from "./networkingStatuses.ts";
import { isInteractionDismissed } from "./interactionState.ts";
import { industryReviewCandidates, isActiveIndustry } from "./industryReviewEligibility.ts";
import type { ContactRow, InteractionRow, ObjectiveRow } from "./readModel";

export type Answer = "yes" | "no" | null;
type Activity = Pick<InteractionRow, "id" | "occurred_at" | "interaction_type" | "metadata">;
type Participant = { contact_id: string | null; interaction_id: string };
export type ReviewActivity = { count: number; latest: Pick<Activity, "id" | "occurred_at" | "interaction_type"> | null };

// The reader applies withoutCancelledCalendar before pagination. Keep this fold
// independent of pages and count a repeated participant only once per contact.
export function summarizeInteractions(rows: readonly Activity[], participants: readonly Participant[], now: number) {
  const valid = new Map(rows.filter(r => {
    const time = Date.parse(r.occurred_at ?? "");
    return !isInteractionDismissed(r) && Number.isFinite(time) && time <= now;
  }).map(r => [r.id, r]));
  const result = new Map<string, ReviewActivity>();
  const seen = new Map<string, Set<string>>();
  for (const p of participants) {
    const r = valid.get(p.interaction_id);
    if (!r || !p.contact_id) continue;
    const ids = seen.get(p.contact_id) ?? new Set<string>();
    if (ids.has(r.id)) continue;
    ids.add(r.id);
    seen.set(p.contact_id, ids);
    const prev = result.get(p.contact_id)?.latest;
    const d = Date.parse(r.occurred_at!);
    const newer = !prev || d > Date.parse(prev.occurred_at!) || (d === Date.parse(prev.occurred_at!) && r.id < prev.id);
    result.set(p.contact_id, {count: ids.size, latest: newer ? r : prev!});
  }
  return result;
}

export type ReviewContact = Pick<ContactRow, "id" | "display_name" | "company" | "role" | "networking_status" | "networking_focus" | "is_active"> & {
  industries_reviewed_at: string | null;
};
export type ReviewObjective = Pick<ObjectiveRow, "id" | "objective_name" | "objective_type" | "is_active"> & {cycle_id:string};
export type CardContact = ReviewContact & {activity:ReviewActivity; hasPriority:boolean; answers: Record<string,Answer>};
const byName = new Intl.Collator("es-CL", {sensitivity:"base"});
const cmpId = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
const rank = (s:string) => NETWORKING_STATUSES.findIndex(x=>x===s);
export function disposition(row:CardContact) {
  if (!row.networking_focus) return "removed";
  const values = Object.values(row.answers);
  if (row.industries_reviewed_at !== null || values.includes("yes")) return "resolved";
  if (!values.length || values.includes(null)) return "pending";
  return "focus";
}
export function reviewQueue(input:{cycle:string|null;contacts:readonly ReviewContact[];objectives:readonly ReviewObjective[];
  assignments:readonly {contact_id:string;objective_id:string}[];activity:ReadonlyMap<string,ReviewActivity>}) {
  const active = input.objectives.filter(o=>o.cycle_id===input.cycle && o.is_active);
  const industries = active.filter(o=>isActiveIndustry(input.cycle,o)).sort((a,b)=>byName.compare(a.objective_name,b.objective_name)||cmpId(a.id,b.id));
  const activeIds = new Set(active.map(o=>o.id));
  // Active-cycle Priority is only for ranking.
  const hasPriority = new Set(input.assignments.filter(a=>activeIds.has(a.objective_id)).map(a=>a.contact_id));
  const contacts:CardContact[] = [];
  for (const c of industryReviewCandidates(input)??[]) {
    const answers=Object.fromEntries(industries.map(o=>[o.id,null])) as Record<string,Answer>;
    contacts.push({...c,answers,hasPriority:hasPriority.has(c.id),activity:input.activity.get(c.id)??{count:0,latest:null}});
  }
  contacts.sort((a,b)=>Number(a.hasPriority)-Number(b.hasPriority) || rank(b.networking_status)-rank(a.networking_status) ||
    b.activity.count-a.activity.count || byName.compare(a.display_name,b.display_name) || cmpId(a.id,b.id));
  return {industries,contacts};
}
