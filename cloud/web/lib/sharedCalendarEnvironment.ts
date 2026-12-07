export const devProject = "wwlbxrdnrojqkhdxkzdx";
export const prodProject = "ppowxoglqspwvsgyxlft";
export const devOrigin = "https://" + devProject + ".supabase.co";
export const prodOrigin = "https://" + prodProject + ".supabase.co";

// UI availability is not authorization: the server verifies the token and the database cohort.
export function sharedCalendarBuild() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL === devOrigin ||
    (process.env.NEXT_PUBLIC_SUPABASE_URL === prodOrigin && process.env.NEXT_PUBLIC_SHARED_CALENDAR_PROD === "1");
}

export function productionCalendarRuntime(env: NodeJS.ProcessEnv) {
  return env.VERCEL_ENV === "production" && env.NEXT_PUBLIC_SUPABASE_URL === prodOrigin &&
    env.NEXT_PUBLIC_SHARED_CALENDAR_PROD === "1" && env.SHARED_CALENDAR_PROD_MANUAL === "1" &&
    !env.SHARED_CALENDAR_DEV_MANUAL && !env.SHARED_CALENDAR_DEV_TESTER;
}
