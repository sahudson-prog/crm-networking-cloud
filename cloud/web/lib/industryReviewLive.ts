import { readCompletePages } from "./completeRead";
import { CALENDAR_VISIBILITY_JOIN, withoutCancelledCalendar } from "./interactionState";
import { networkingContextFromCycles, readNetworkingCycles } from "./networkingCycles";
import { notifyNetworkingDataChanged } from "./networkingDataRevision";
import { supabase } from "./supabaseClient";
import { reviewQueue, summarizeInteractions, type CardContact, type ReviewContact, type ReviewObjective } from "./industryReview";
import { applyIndustryChange, requiresIndustryWrite, type IndustryChange, type IndustryReceipt, type IndustryStore } from "./industryReviewSession";

type Contact = ReviewContact & { updated_at: string };
type Assignment = { id: string; contact_id: string; objective_id: string; objective: ReviewObjective | null };
type Interaction = Parameters<typeof summarizeInteractions>[0][number] & { participants: { contact_id: string; interaction_id: string }[] };
type Direction = "assign" | "unassign" | "remove" | "restore";
type Proof = { id: string; updated_at: string; industries_reviewed_at: string | null; networking_focus: boolean; link_id: string | null };

const empty = () => ({contacts: [], industries: []});
const key = (contact: string, industry: string) => contact + "/" + industry;
const readBatchSize = 80;
const concurrentReadBatches = 4;

async function readInBatches<T>(ids: readonly string[], read: (batch: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; offset < ids.length; offset += readBatchSize * concurrentReadBatches) {
    const pending: Promise<T[]>[] = [];
    for (let start = offset; start < Math.min(ids.length, offset + readBatchSize * concurrentReadBatches); start += readBatchSize) {
      pending.push(read(ids.slice(start, start + readBatchSize)));
    }
    for (const batch of await Promise.all(pending)) rows.push(...batch);
  }
  return rows;
}

export function createLiveIndustryReviewStore(): IndustryStore & { close(): void } {
  let owner: string | null = null;
  let scope: {cycleId: string | null; token: string} | null = null;
  let generation = 0;
  let changed = false;
  let busy = false;
  let uncertain = false;
  let closed = false;
  let canRecordSeen = false;
  const rows = new Map<string, CardContact>();
  const versions = new Map<string, string>();
  const links = new Map<string, string>();
  const receipts = new Map<IndustryReceipt, IndustryChange>();
  const attemptedIds = new Map<string, string>();

  function refreshAfterExit() {
    if (changed && closed && !busy) {
      changed = false;
      notifyNetworkingDataChanged();
    }
  }

  async function official(contactId: string, action: Direction, industry: string | null = null) {
    if (!supabase || !owner || !scope?.cycleId || closed || uncertain) throw Error("industry_review_reopen_required");
    const previous = versions.get(contactId);
    if (!previous) throw Error("industry_review_contact_unknown");
    const pair = industry && key(contactId, industry);
    let link: string | null = null;
    if (action === "assign" && pair) {
      link = attemptedIds.get(pair) ?? crypto.randomUUID();
      attemptedIds.set(pair, link);
    }
    if (action === "unassign" && pair) link = links.get(pair) ?? null;
    if (industry && !link) throw Error("industry_review_link_unknown");
    let response: Awaited<ReturnType<typeof supabase.rpc>>;
    try {
      response = await supabase.rpc("write_industry_review_v1", {
        p_cycle: scope.cycleId, p_context: scope.token, p_contact: contactId, p_action: action,
        p_industry: industry, p_link: link, p_expected_version: previous
      });
    } catch {
      uncertain = true;
      changed = true;
      throw Error("industry_review_reopen_required");
    }
    if (response.error) {
      // A returned SQL exception is definitive; transport failures and stale state are not retried blindly.
      if (!/^[0-9A-Z]{5}$/.test(response.error.code ?? "") || response.error.code === "40001") {
        uncertain = true;
        changed = true;
        throw Error("industry_review_reopen_required");
      }
      throw response.error;
    }
    const proof = response.data as Proof | null;
    if (!proof || proof.id !== contactId || typeof proof.updated_at !== "string" || typeof proof.networking_focus !== "boolean"
      || (industry && proof.link_id !== link)) {
      uncertain = true;
      changed = true;
      throw Error("industry_review_reopen_required");
    }
    versions.set(contactId, proof.updated_at);
    if (pair && action === "assign" && link) links.set(pair, link);
    if (pair && action === "unassign") links.delete(pair);
    if (pair) attemptedIds.delete(pair);
    changed = true;
    return {industries_reviewed_at: proof.industries_reviewed_at, networking_focus: proof.networking_focus};
  }

  return {
    async read() {
      if (!supabase || busy || closed) throw Error("industry_review_unavailable");
      const client = supabase;
      const requested = ++generation;
      rows.clear(); versions.clear(); links.clear(); receipts.clear(); attemptedIds.clear(); uncertain=false; canRecordSeen=false;
      const [{data, error}, cycles] = await Promise.all([client.auth.getUser(),readNetworkingCycles()]);
      if (error || !data.user) throw Error("industry_review_access_changed");
      const user = data.user.id;
      const current = networkingContextFromCycles(cycles);
      if (!current.cycleId) return empty();

      const [contacts, deck, seenResult] = await Promise.all([
        // The optional ledger must not prevent the existing game from loading.
        readCompletePages<Contact>(async (from,to) => await client.from("contacts")
          .select("id,display_name,company,role,networking_status,networking_focus,is_active,industries_reviewed_at,updated_at",{count:"exact"})
          .eq("user_id",user).eq("is_active",true).eq("networking_focus",true).is("industries_reviewed_at",null).order("id").range(from,to),500),
        readCompletePages<ReviewObjective>(async (from,to) => await client.from("objectives")
          .select("id,cycle_id,objective_name,objective_type,is_active",{count:"exact"})
          .eq("user_id",user).eq("cycle_id",current.cycleId!).eq("is_active",true).eq("objective_type","INDUSTRY").order("id").range(from,to),500),
        readCompletePages<{id:string}>(async(from,to) =>
          await client.from("industry_game_seen").select("id:contact_id",{count:"exact"})
            .eq("user_id",user).order("contact_id").range(from,to),500).catch(() => null)
      ]);
      if (!deck.length) return empty();
      const contactIds = contacts.map(c => c.id);
      const assignments = await readInBatches(contactIds, batch => readCompletePages<Assignment>(async (from,to) => {
          const result=await client.from("contact_objective_assignments")
            .select("id,contact_id,objective_id,objective:objectives!inner(id,cycle_id,objective_name,objective_type,is_active)",{count:"exact"})
            .eq("user_id",user).in("contact_id",batch).order("id").range(from,to);
          return {...result,data:result.data?.map(item=>({...item,objective:Array.isArray(item.objective)?item.objective[0]??null:item.objective}))??null};
      },500));
      const objectives = [...new Map([...deck,...assignments.flatMap(a=>a.objective?[a.objective]:[])].map(o=>[o.id,o])).values()];
      const base = {cycle:current.cycleId,contacts,objectives,assignments};
      const candidateIds=reviewQueue({...base,activity:new Map()}).contacts.map(c=>c.id);
      const now=Date.now();
      const history = await readInBatches(candidateIds, batch => readCompletePages<Interaction>(async(from,to)=>{
          const result=await withoutCancelledCalendar(client.from("interactions")
            .select(`id,interaction_type,occurred_at,deleted:metadata->deleted,dismissed:metadata->dismissed,participants:interaction_participants!inner(contact_id,interaction_id),${CALENDAR_VISIBILITY_JOIN}`,{count:"exact"}))
            .eq("user_id",user).in("participants.contact_id",batch).lte("occurred_at",new Date(now).toISOString()).order("id").range(from,to);
          return {...result,data:result.data?.map(item=>({id:item.id,interaction_type:item.interaction_type,occurred_at:item.occurred_at,
            metadata:{deleted: Boolean(item.deleted),dismissed:Boolean(item.dismissed)},participants:item.participants}))??null};
      },500));
      const confirmed = await client.auth.getUser();
      if (confirmed.error || confirmed.data.user?.id!==user || requested!==generation || closed) throw Error("industry_review_access_changed");
      const snapshot = reviewQueue({...base,activity:summarizeInteractions(history,history.flatMap(item=>item.participants),now)});
      owner = user; scope = current; canRecordSeen = seenResult !== null;
      for (const c of contacts) versions.set(c.id,c.updated_at);
      for (const row of snapshot.contacts) rows.set(row.id,row);
      return { ...snapshot, seenIds: seenResult?.map(row => row.id) };
    },
    async markSeen(contactId) {
      if (!supabase || !owner || !canRecordSeen || closed || !rows.has(contactId)) return;
      const { error } = await supabase.from("industry_game_seen").upsert(
        { user_id: owner, contact_id: contactId },
        { onConflict:"user_id,contact_id", ignoreDuplicates:true }
      );
      if (error) throw error;
    },
    async save(id, change) {
      if (busy || closed || uncertain) throw Error("industry_review_reopen_required");
      const before=rows.get(id);
      if (!before) throw Error("industry_review_contact_unknown");
      busy=true;
      try {
        let after=applyIndustryChange(before,change);
        if (requiresIndustryWrite(before,change)) {
          const proof=change.kind==="answer"
            ? await official(id,change.value==="yes"?"assign":"unassign",change.industryId)
            : await official(id,"remove");
          after={...after,...proof};
        }
        const receipt={before,after,token:crypto.randomUUID()};
        rows.set(id,after); receipts.set(receipt,change);
        return receipt;
      } finally {busy=false;refreshAfterExit();}
    },
    async undo(receipt) {
      const change=receipts.get(receipt), id=receipt.before.id;
      if (busy || closed || uncertain || !change || rows.get(id)!==receipt.after) throw Error("industry_review_undo_stale");
      busy=true;
      try {
        if (change.kind==="remove") await official(id,"restore");
        if (change.kind==="answer" && requiresIndustryWrite(receipt.before,change)) {
          await official(id,change.value==="yes"?"unassign":"assign",change.industryId);
        }
        rows.set(id,receipt.before); receipts.delete(receipt);
        return receipt.before;
      } finally {busy=false;refreshAfterExit();}
    },
    close() {closed=true;generation++;refreshAfterExit();}
  };
}
