import { readAllActiveContacts, readAllInteractions, readInteractionParticipants, readExternalSourcesForInteractions, readDashboardReferrals } from "./cloudData";
import {readSharedView} from "./indicatorReads";
import {devOrigin} from "./sharedCalendarEnvironment";
import {reportReadFailure} from "./readDiagnostics";

/** Existing dashboard detail readers; never used as the source of the tracking metrics. */
export async function readDashboardDetails(scope:"all"|"planning"|"interactions"|"referrals"="all") {
  return readSharedView(`dashboard-details:${scope}`,()=>readDetails(scope));
}
async function readDetails(scope:"all"|"planning"|"interactions"|"referrals") {
  async function detailRead<T>(part: "contacts" | "interactions" | "participants", load: () => Promise<T>): Promise<T> {
    try { return await load(); } catch (error) {
      if (scope === "planning" && process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_SUPABASE_URL === devOrigin) {
        const diagnostic = error instanceof Error && !("code" in error) && /^complete_read_[a-z_]+$/.test(error.message)
          ? { code: error.message } : error;
        reportReadFailure("dashboard.planning." + part, diagnostic);
      }
      throw error;
    }
  }
  const [contacts, interactions, participants, referrals] = await Promise.all([
    detailRead("contacts",()=>readAllActiveContacts(true)),
    detailRead("interactions",()=>readSharedView("interactions",readAllInteractions)),
    detailRead("participants",()=>readSharedView("participants",()=>readInteractionParticipants(true))),
    scope==="all"||scope==="referrals"?readSharedView("referrals",readDashboardReferrals):Promise.resolve([])
  ]);
  const sources = scope==="all"||scope==="interactions"?await readSharedView("interaction-sources",()=>readExternalSourcesForInteractions(interactions.map(i => i.id), true)):[];
  return { contacts, interactions, participants, referrals, sources };
}
export type DashboardDetails = Awaited<ReturnType<typeof readDashboardDetails>>;
