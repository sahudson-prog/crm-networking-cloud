"use client";

import { useSearchParams } from "next/navigation";
import { ReadOnlyContacts } from "./ReadOnlyContacts";
import { ReadOnlyDashboard } from "./ReadOnlyDashboard";
import { OpportunityWorkspace } from "./OpportunityWorkspace";
import { IndustryReviewEntry } from "./IndustryReviewEntry";
import { RecentContactsCarousel } from "./RecentContactsCarousel";

export function HomeView() {
  // Preserve old /?contactId=... bookmarks without keeping the contact list at /.
  const contactId = useSearchParams().get("contactId");
  return contactId ? <ReadOnlyContacts view="contacts" /> : <IndustryReviewEntry origin="Inicio" showLauncher={false}><ReadOnlyDashboard view="home" /></IndustryReviewEntry>;
}
function producingExtras(boardContacts: ReadonlyMap<string, string> | null) {
  return <>
    <OpportunityWorkspace />
    {boardContacts ? <RecentContactsCarousel boardContacts={boardContacts} /> : null}
  </>;
}
export function RegisterProgressView() {
  return <div className="grid structural-view">
    <ReadOnlyContacts view="states" afterStates={producingExtras} />
  </div>;
}
export function PlanningView() {
  return <IndustryReviewEntry origin="Planificar">{launcher => <ReadOnlyDashboard view="planning" planningAction={launcher} />}</IndustryReviewEntry>;
}
export function ContactsView() {
  const contactId = useSearchParams().get("contactId");
  return <IndustryReviewEntry origin="Contactos" canLaunch={!contactId}><div className="grid structural-view">
    <ReadOnlyContacts view="contacts" />
    {contactId ? null : <ReadOnlyDashboard view="referrals" />}
  </div></IndustryReviewEntry>;
}
