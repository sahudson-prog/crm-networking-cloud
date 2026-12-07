"use client";
export async function manualRequest(body: object, owner?: string) {
  const {supabase} = await import("./supabaseClient");
  const session = await supabase?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token || session?.error || (owner && session?.data.session?.user.id!==owner)) throw Error("session");
  const res = await fetch("/api/shared-calendar/manual",{method:"POST",cache:"no-store",redirect:"error",
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  if (!res.ok) throw Error("calendar_request_failed");
  return res.json();
}
