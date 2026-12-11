import type {SupabaseClient} from "@supabase/supabase-js";
import {readCompletePages} from "./completeRead.ts";
import {industryReviewCandidates,type IndustryEligibilityContact,type IndustryEligibilityObjective} from "./industryReviewEligibility.ts";

// Only the metadata needed for eligibility. Never load the game's rankings,
// seen ledger, contact details, or interaction history for the Inicio pill.
export async function readIndustryPendingCount(client:SupabaseClient,user:string,cycle:string):Promise<number|null> {
  const [contacts,objectives,assignments]=await Promise.all([
    readCompletePages<IndustryEligibilityContact>(async(from,to)=>await client.from("contacts")
      .select("id,is_active,networking_focus,industries_reviewed_at",{count:"exact"})
      .eq("user_id",user).eq("is_active",true).eq("networking_focus",true).is("industries_reviewed_at",null)
      .order("id").range(from,to)),
    readCompletePages<IndustryEligibilityObjective>(async(from,to)=>await client.from("objectives")
      .select("id,cycle_id,objective_type,is_active",{count:"exact"}).eq("user_id",user).eq("objective_type","INDUSTRY")
      .order("id").range(from,to)),
    readCompletePages<{id:string;contact_id:string;objective_id:string}>(async(from,to)=>await client.from("contact_objective_assignments")
      .select("id,contact_id,objective_id,objective:objectives!inner(objective_type)",{count:"exact"})
      .eq("user_id",user).eq("objective.objective_type","INDUSTRY").order("id").range(from,to))
  ]);
  return industryReviewCandidates({cycle,contacts,objectives,assignments})?.length??null;
}
