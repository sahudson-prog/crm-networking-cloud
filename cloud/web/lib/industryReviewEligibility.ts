export type IndustryEligibilityContact = {
  id: string; is_active: boolean; networking_focus: boolean; industries_reviewed_at: string | null;
};
export type IndustryEligibilityObjective = {id:string;cycle_id:string;objective_type:string;is_active:boolean};
export type IndustryEligibilityAssignment = {contact_id:string;objective_id:string};

export function isActiveIndustry(cycle: string|null, objective: IndustryEligibilityObjective) {
  return cycle!==null && objective.cycle_id===cycle && objective.is_active && objective.objective_type==="INDUSTRY";
}
export function industryReviewCandidates<T extends IndustryEligibilityContact>(input:{
  cycle:string|null; contacts:readonly T[]; objectives:readonly IndustryEligibilityObjective[];
  assignments:readonly IndustryEligibilityAssignment[];
}): T[]|null {
  if(!input.objectives.some(objective=>isActiveIndustry(input.cycle,objective))) return null;
  const ids=new Set(input.objectives.filter(o=>o.objective_type==="INDUSTRY").map(o=>o.id));
  const assigned=new Set(input.assignments.filter(a=>ids.has(a.objective_id)).map(a=>a.contact_id));
  return input.contacts.filter(c=>c.is_active===true&&c.networking_focus===true&&c.industries_reviewed_at===null&&!assigned.has(c.id));
}
