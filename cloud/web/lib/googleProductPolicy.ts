// Data connectors are retired for every profile. Identity login and shared feeds are independent.
export const GOOGLE_DATA_OAUTH_ENABLED = false;
export const GOOGLE_GMAIL_ENABLED = GOOGLE_DATA_OAUTH_ENABLED;
export const GOOGLE_CALENDAR_OWNED_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned.readonly";
export const GOOGLE_CALENDAR_LEGACY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";

export function googleProductOperationEnabled(_operation: string): boolean {
  return GOOGLE_DATA_OAUTH_ENABLED;
}

export function requireGoogleDataAccess() {
  if (!GOOGLE_DATA_OAUTH_ENABLED) throw new Error("Esta fuente no está disponible en esta versión.");
}

export const googleDataFetch: typeof fetch = (...args) => {
  requireGoogleDataAccess();
  return fetch(...args);
};

export function calendarScopeGranted(scopes: readonly string[]) {
  return scopes.includes(GOOGLE_CALENDAR_OWNED_SCOPE) || scopes.includes(GOOGLE_CALENDAR_LEGACY_SCOPE);
}
